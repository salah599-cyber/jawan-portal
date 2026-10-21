import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { db } from "@/lib/db";
import { logAudit } from "@/lib/audit/log";
import { sendCalendarDigests } from "@/lib/calendar/digest";
import { refreshFxRatesFromYahoo } from "@/lib/fx/refresh-rates";
import { refreshPreciousMetalPrices } from "@/lib/assets/refresh-precious-metal-prices";
import { PUBLIC_MARKETS_PATH } from "@/lib/public-markets/constants";
import { refreshGccEodPrices, refreshPublicMarketPrices } from "@/lib/public-markets/refresh-prices";
import { sendMonthlyBoardPacks } from "@/lib/reports/board-pack-email";

const execFileAsync = promisify(execFile);

export const CRON_JOB_NAMES = [
  "sync-schema",
  "refresh-public-prices",
  "refresh-gcc-eod-prices",
  "refresh-msx-prices",
  "refresh-precious-metal-prices",
  "refresh-fx-rates",
  "refresh-aggregates",
  "document-expiry",
  "expense-reminders",
  "calendar-digest",
  "generate-reports",
] as const;

export type CronJobName = (typeof CRON_JOB_NAMES)[number];

function revalidateMarketPaths() {
  revalidatePath(PUBLIC_MARKETS_PATH);
  revalidatePath("/portfolio/msx");
  revalidatePath("/dashboard");
  revalidatePath("/assets");
}

async function runSyncSchema() {
  const scripts = [
    "sync-pe-schema.cjs",
    "sync-public-markets-schema.cjs",
    "sync-real-estate-schema.cjs",
    "sync-asset-types-schema.cjs",
    "sync-cash-management-schema.cjs",
    "sync-calendar-schema.cjs",
    "sync-lp-fund-schema.cjs",
    "sync-insurance-schema.cjs",
    "sync-family-schema.cjs",
    "sync-contacts-schema.cjs",
    "sync-users-schema.cjs",
    "sync-precious-metals-schema.cjs",
    "sync-loan-schema.cjs",
    "sync-exit-roi-schema.cjs",
    "sync-exit-settlement-schema.cjs",
    "sync-transfer-letters-schema.cjs",
    "sync-file-download-request-schema.cjs",
    "sync-assistant-schema.cjs",
  ].map((name) => path.join(process.cwd(), "scripts", name));

  const results = await Promise.all(
    scripts.map((script) => execFileAsync("node", [script], { env: process.env, timeout: 120_000 })),
  );

  return NextResponse.json({
    ok: true,
    job: "sync-schema",
    stdout: results.map((r) => r.stdout.trim()).filter(Boolean).join("\n"),
    stderr:
      results
        .map((r) => r.stderr.trim())
        .filter(Boolean)
        .join("\n") || undefined,
  });
}

async function runRefreshAggregates() {
  const SOON_DAYS = 30;
  const CHEQUE_SOON_DAYS = 7;
  const now = new Date();
  const soonHorizon = new Date(now);
  soonHorizon.setDate(soonHorizon.getDate() + SOON_DAYS);
  const chequeHorizon = new Date(now);
  chequeHorizon.setDate(chequeHorizon.getDate() + CHEQUE_SOON_DAYS);

  const [expiringDocuments, expiringVehicles, expiringCompanies, dueCheques, maturingLoans, overdueExpenses] =
    await Promise.all([
      db.document.count({ where: { expiryDate: { lte: soonHorizon } } }),
      db.vehicle.count({
        where: {
          OR: [
            { registrationExpiryDate: { lte: soonHorizon } },
            { insuranceExpiryDate: { lte: soonHorizon } },
          ],
        },
      }),
      db.registeredCompany.count({ where: { registrationExpiryDate: { lte: soonHorizon } } }),
      db.cheque.count({
        where: { status: { in: ["PENDING", "DEPOSITED"] }, dueDate: { lte: chequeHorizon }, deletedAt: null },
      }),
      db.liability.count({ where: { status: "ACTIVE", maturityDate: { lte: soonHorizon } } }),
      db.expense.count({ where: { status: { in: ["PENDING", "OVERDUE"] }, dueDate: { lt: now } } }),
    ]);

  const digest = {
    expiringDocuments,
    expiringVehicles,
    expiringCompanies,
    dueCheques,
    maturingLoans,
    overdueExpenses,
    totalNeedingAttention:
      expiringDocuments + expiringVehicles + expiringCompanies + dueCheques + maturingLoans + overdueExpenses,
  };

  await logAudit({
    action: "CRON_DAILY_DIGEST",
    resource: "SYSTEM_DIGEST",
    metadata: digest,
  });

  return NextResponse.json({ ok: true, job: "refresh-aggregates", ...digest });
}

export async function runCronJob(job: string): Promise<NextResponse> {
  try {
    switch (job) {
      case "sync-schema":
        return await runSyncSchema();
      case "refresh-public-prices": {
        const result = await refreshPublicMarketPrices();
        revalidateMarketPaths();
        return NextResponse.json({ ok: true, job, ...result });
      }
      case "refresh-gcc-eod-prices":
      case "refresh-msx-prices": {
        const result = await refreshGccEodPrices();
        revalidateMarketPaths();
        return NextResponse.json({ ok: true, job, ...result });
      }
      case "refresh-precious-metal-prices": {
        const result = await refreshPreciousMetalPrices();
        revalidatePath("/assets");
        revalidatePath("/dashboard");
        return NextResponse.json({ ok: true, job, ...result });
      }
      case "refresh-fx-rates": {
        const result = await refreshFxRatesFromYahoo();
        return NextResponse.json({ ok: true, job, ...result });
      }
      case "refresh-aggregates":
        return await runRefreshAggregates();
      case "document-expiry":
      case "expense-reminders":
        return NextResponse.json({
          ok: true,
          job,
          delegatedTo: "calendar-digest",
          skipped: true,
        });
      case "calendar-digest": {
        const result = await sendCalendarDigests();
        return NextResponse.json({ ok: true, job, ...result });
      }
      case "generate-reports": {
        const result = await sendMonthlyBoardPacks();
        return NextResponse.json({ ok: true, job, ...result });
      }
      default:
        return NextResponse.json({ error: "Unknown cron job." }, { status: 404 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cron job failed.";
    console.error(`cron ${job} failed:`, error);
    return NextResponse.json({ ok: false, job, error: message }, { status: 500 });
  }
}
