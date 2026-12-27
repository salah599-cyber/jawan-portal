import { db } from "@/lib/db";
import { ensurePeSchema } from "@/lib/db/ensure-pe-schema";
import { canAccess, getModulePermission } from "@/lib/permissions/access";
import {
  assetEntityFilter,
  carEntityFilter,
  cashBankAccountFilter,
  companyEntityFilter,
  documentFilter,
  insurancePolicyEntityFilter,
  familyMemberFilter,
  successionPlanFilter,
  contactEntityFilter,
  expenseEntityFilter,
  loanEntityFilter,
  chequeEntityFilter,
  proposalEntityFilter,
  landEntityFilter,
  rePropertyEntityFilter,
} from "@/lib/permissions/scoped-queries";
import type { UserContext } from "@/lib/permissions/types";
import { listPeCompanies } from "@/lib/data/pe-portfolio";
import { ensureLpFundSchema } from "@/lib/db/ensure-lp-fund-schema";
import { listLpCommitments } from "@/lib/data/lp-fund";
import { ACTIVE_LP_COMMITMENT_STATUSES } from "@/lib/lp/constants";
import { ensureInsuranceSchema } from "@/lib/db/ensure-insurance-schema";
import { ensureFamilySchema } from "@/lib/db/ensure-family-schema";
import { ensureContactsSchema } from "@/lib/db/ensure-contacts-schema";
import { isExpiringWithinDays, resolvePolicyStatus } from "@/lib/insurance/helpers";
import {
  familyExpiryReminderCalendarDate,
  isInFamilyExpiryReminderWindow,
  isPassportIdType,
} from "@/lib/family/helpers";
import { isFollowUpDueWithinDays } from "@/lib/contacts/helpers";
import {
  countActivePeCompanies,
  formatPeCarryingDetail,
} from "@/lib/pe/portfolio-rollup";
import { convertToOmr } from "@/lib/reports/helpers";
import { ASSET_CATEGORY_LABELS } from "@/lib/labels";
import { getNetWorthTrend, type NetWorthTrend } from "@/lib/portfolio/net-worth-trend";
import {
  getPortfolioPerformance,
  type PortfolioPerformance,
} from "@/lib/portfolio/performance";
import type { PerformancePeriod } from "@/lib/portfolio/performance-period";
import { getPortfolioRollup } from "@/lib/portfolio/rollup";
import { getAssetLinkedModule } from "@/lib/assets/linked-module";
import { getExitAnalyticsSummary, type ExitAnalyticsSummary } from "@/lib/portfolio/exit-analytics";

export type { ExitAnalyticsSummary } from "@/lib/portfolio/exit-analytics";

export type { NetWorthTrend, PerformancePeriod, PortfolioPerformance };

export type CurrencyTotal = {
  currency: string;
  amount: number;
};

export type CategoryBreakdown = {
  category: string;
  label: string;
  count: number;
  totals: CurrencyTotal[];
};

export type ModuleSummary = {
  module: string;
  label: string;
  href: string;
  count: number;
  detail?: string;
};

export type DashboardReminder = {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  date: Date | null;
  href: string;
  severity: "warning" | "danger";
};

export type DashboardRecentExit = {
  id: string;
  exitType: string;
  exitDate: Date;
  proceeds: { toString(): string } | null;
  currency: string;
  counterparty: string | null;
  realizedGain: { toString(): string } | null;
  realizedGainPct: { toString(): string } | null;
  href: string;
  asset: {
    id: string;
    name: string;
    category: string;
    entity: { name: string };
  };
};

export type DashboardPendingProposal = {
  id: string;
  name: string;
  suggestedAmount: { toString(): string };
  currency: string;
  submittedAt: Date | null;
  submittedBy: { firstName: string | null; lastName: string | null; email: string };
};

export type AllocationSlice = {
  category: string;
  label: string;
  count: number;
  amountOmr: number;
  percentage: number;
};

export type CurrencyAllocationSlice = {
  currency: string;
  amountNative: number;
  amountOmr: number;
  percentage: number;
};

export type DashboardSummary = {
  portfolioTotals: CurrencyTotal[];
  liabilityTotals: CurrencyTotal[];
  netWorthTotals: CurrencyTotal[];
  portfolioTotalOmr: number;
  netWorthTotalOmr: number;
  activeAssetCount: number;
  reminderCount: number;
  categoryBreakdown: CategoryBreakdown[];
  allocationSlices: AllocationSlice[];
  currencyAllocationSlices: CurrencyAllocationSlice[];
  portfolioPerformance: PortfolioPerformance;
  netWorthTrend: NetWorthTrend | null;
  moduleSummaries: ModuleSummary[];
  reminders: DashboardReminder[];
  recentExits: DashboardRecentExit[];
  exitAnalytics: ExitAnalyticsSummary;
  pendingProposals: DashboardPendingProposal[];
};

function mapToTotals(map: Map<string, number>): CurrencyTotal[] {
  return [...map.entries()]
    .map(([currency, amount]) => ({ currency, amount }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

function subtractTotals(assets: CurrencyTotal[], liabilities: CurrencyTotal[]): CurrencyTotal[] {
  const map = new Map<string, number>();
  for (const item of assets) {
    map.set(item.currency, (map.get(item.currency) ?? 0) + item.amount);
  }
  for (const item of liabilities) {
    map.set(item.currency, (map.get(item.currency) ?? 0) - item.amount);
  }
  return mapToTotals(map);
}

async function consolidateMapToOmr(map: Map<string, number>): Promise<number> {
  let total = 0;
  for (const [currency, amount] of map.entries()) {
    if (amount <= 0) continue;
    total += await convertToOmr(amount, currency);
  }
  return total;
}

function categoryLabel(category: string): string {
  return category.startsWith("custom:")
    ? category.slice("custom:".length)
    : (ASSET_CATEGORY_LABELS[category] ?? category);
}

async function buildAllocationSlices(
  categoryMap: Map<string, { count: number; totals: Map<string, number> }>,
  portfolioTotalOmr: number,
): Promise<AllocationSlice[]> {
  const slices = await Promise.all(
    [...categoryMap.entries()].map(async ([category, data]) => {
      const amountOmr = await consolidateMapToOmr(data.totals);
      return {
        category,
        label: categoryLabel(category),
        count: data.count,
        amountOmr,
        percentage: 0,
      };
    }),
  );

  return slices
    .filter((slice) => slice.amountOmr > 0)
    .map((slice) => ({
      ...slice,
      percentage: portfolioTotalOmr > 0 ? (slice.amountOmr / portfolioTotalOmr) * 100 : 0,
    }))
    .sort((a, b) => b.amountOmr - a.amountOmr);
}

async function buildCurrencyAllocationSlices(
  portfolioMap: Map<string, number>,
  portfolioTotalOmr: number,
): Promise<CurrencyAllocationSlice[]> {
  const slices = await Promise.all(
    [...portfolioMap.entries()].map(async ([currency, amountNative]) => {
      if (amountNative <= 0) return null;
      const amountOmr = await convertToOmr(amountNative, currency);
      return {
        currency,
        amountNative,
        amountOmr,
        percentage: 0,
      };
    }),
  );

  return slices
    .filter((slice): slice is CurrencyAllocationSlice => slice != null && slice.amountOmr > 0)
    .map((slice) => ({
      ...slice,
      percentage: portfolioTotalOmr > 0 ? (slice.amountOmr / portfolioTotalOmr) * 100 : 0,
    }))
    .sort((a, b) => b.amountOmr - a.amountOmr);
}

function bankAccountFilter(ctx: UserContext) {
  const level = getModulePermission(ctx, "ASSETS");
  if (level === "FULL" || level === "READ") return {};
  if (level === "FILTERED") return { entityId: { in: ctx.entityIds } };
  return { id: "__none__" };
}

function daysUntil(date: Date) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export type DashboardSummaryOptions = {
  performancePeriod?: PerformancePeriod;
};

export async function getDashboardSummary(
  ctx: UserContext,
  options: DashboardSummaryOptions = {},
): Promise<DashboardSummary> {
  const portfolioMap = new Map<string, number>();
  const liabilityMap = new Map<string, number>();
  const categoryMap = new Map<string, { count: number; totals: Map<string, number> }>();
  const moduleSummaries: ModuleSummary[] = [];
  const reminders: DashboardReminder[] = [];
  const useCalendarReminders = canAccess(ctx, "CALENDAR");

  function pushReminder(reminder: DashboardReminder) {
    if (!useCalendarReminders) reminders.push(reminder);
  }

  let recentExits: DashboardRecentExit[] = [];
  let pendingProposals: DashboardPendingProposal[] = [];

  let activeAssetCount = 0;
  const assetValuesById = new Map<string, number>();

  if (canAccess(ctx, "ASSETS")) {
    const bankAccountCount = await db.bankAccount.count({ where: bankAccountFilter(ctx) });

    moduleSummaries.push({
      module: "ASSETS",
      label: "Assets",
      href: "/assets",
      count: 0,
    });

    moduleSummaries.push({
      module: "BANK",
      label: "Bank Accounts",
      href: "/assets/bank-details",
      count: bankAccountCount,
    });

    const exitHorizon = new Date();
    exitHorizon.setMonth(exitHorizon.getMonth() - 12);
    const rawRecentExits = await db.assetExit.findMany({
      where: {
        exitDate: { gte: exitHorizon },
        asset: assetEntityFilter(ctx),
      },
      include: {
        asset: {
          select: {
            id: true,
            name: true,
            category: true,
            entity: { select: { name: true } },
            landParcel: { select: { id: true } },
            vehicle: { select: { id: true } },
            registeredCompany: { select: { id: true } },
            peCompany: { select: { id: true } },
            lpCommitment: { select: { id: true } },
            reProperty: { select: { id: true } },
          },
        },
      },
      orderBy: { exitDate: "desc" },
      take: 8,
    });

    recentExits = rawRecentExits.map((exit) => ({
      id: exit.id,
      exitType: exit.exitType,
      exitDate: exit.exitDate,
      proceeds: exit.proceeds,
      currency: exit.currency,
      counterparty: exit.counterparty,
      realizedGain: exit.realizedGain,
      realizedGainPct: exit.realizedGainPct,
      href: getAssetLinkedModule(exit.asset)?.href ?? `/assets/${exit.asset.id}`,
      asset: {
        id: exit.asset.id,
        name: exit.asset.name,
        category: exit.asset.category,
        entity: { name: exit.asset.entity.name },
      },
    }));
  }

  const exitAnalyticsHorizon = new Date();
  exitAnalyticsHorizon.setMonth(exitAnalyticsHorizon.getMonth() - 12);
  const exitAnalytics = await getExitAnalyticsSummary(ctx, { from: exitAnalyticsHorizon });

  if (canAccess(ctx, "LOANS")) {
    const loanCount = await db.liability.count({
      where: { ...loanEntityFilter(ctx), status: "ACTIVE" },
    });

    moduleSummaries.push({
      module: "LOANS",
      label: "Loan Management",
      href: "/loans",
      count: loanCount,
      detail: loanCount > 0 ? "Active facilities" : undefined,
    });

    const loans = await db.liability.findMany({
      where: { ...loanEntityFilter(ctx), status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        lender: true,
        maturityDate: true,
      },
    });

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 30);

    for (const loan of loans) {
      if (!loan.maturityDate) continue;
      if (loan.maturityDate > horizon) continue;

      pushReminder({
        id: loan.id + "-maturity",
        kind: "document",
        title: loan.name,
        subtitle: "Maturity" + (loan.lender ? " · " + loan.lender : ""),
        date: loan.maturityDate,
        href: "/loans/" + loan.id,
        severity: loan.maturityDate < now ? "danger" : "warning",
      });
    }
  }

  if (canAccess(ctx, "CHEQUES")) {
    const pendingChequeCount = await db.cheque.count({
      where: {
        ...chequeEntityFilter(ctx),
        status: { in: ["PENDING", "DEPOSITED"] },
      },
    });

    moduleSummaries.push({
      module: "CHEQUES",
      label: "Cheque Management",
      href: "/cheques",
      count: pendingChequeCount,
      detail: pendingChequeCount > 0 ? "Pending cheques" : undefined,
    });

    const cheques = await db.cheque.findMany({
      where: {
        ...chequeEntityFilter(ctx),
        status: { in: ["PENDING", "DEPOSITED"] },
        dueDate: { not: null },
      },
      select: {
        id: true,
        chequeNumber: true,
        payee: true,
        dueDate: true,
        direction: true,
      },
    });

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 7);

    for (const cheque of cheques) {
      if (!cheque.dueDate) continue;
      if (cheque.dueDate > horizon) continue;

      pushReminder({
        id: cheque.id + "-due",
        kind: "document",
        title: "Cheque #" + cheque.chequeNumber,
        subtitle: (cheque.direction === "ISSUED" ? "Due · " : "Incoming · ") + cheque.payee,
        date: cheque.dueDate,
        href: "/cheques/" + cheque.id,
        severity: cheque.dueDate < now ? "danger" : "warning",
      });
    }
  }

  if (canAccess(ctx, "CASH_MANAGEMENT")) {
    try {
      const { getCashSummary } = await import("@/lib/data/cash-management");
      const cash = await getCashSummary(ctx);
      const { formatOmr } = await import("@/lib/format");
      moduleSummaries.push({
        module: "CASH_MANAGEMENT",
        label: "Cash Management",
        href: "/cash",
        count: cash.accountCount,
        detail: formatOmr(cash.totalOmr),
      });

      if (cash.staleCount > 0) {
        pushReminder({
          id: "cash-stale",
          kind: "document",
          title: "Cash balances need updating",
          subtitle: cash.staleCount + " account(s) not updated in 30+ days",
          date: cash.lastUpdated,
          href: "/cash",
          severity: "warning",
        });
      }
    } catch {
      const cashCount = await db.bankAccount.count({ where: cashBankAccountFilter(ctx) });
      moduleSummaries.push({
        module: "CASH_MANAGEMENT",
        label: "Cash Management",
        href: "/cash",
        count: cashCount,
      });
    }
  }

  if (canAccess(ctx, "PROPOSALS")) {
    const proposalCount = await db.investmentProposal.count({ where: proposalEntityFilter(ctx) });
    const awaitingMyApproval = await db.investmentProposal.count({
      where: {
        ...proposalEntityFilter(ctx),
        status: "PENDING",
        approvers: { some: { userId: ctx.id, decision: null } },
      },
    });

    moduleSummaries.push({
      module: "PROPOSALS",
      label: "Proposals",
      href: "/proposals",
      count: proposalCount,
      detail: awaitingMyApproval > 0 ? awaitingMyApproval + " awaiting your approval" : undefined,
    });

    pendingProposals = await db.investmentProposal.findMany({
      where: {
        ...proposalEntityFilter(ctx),
        status: "PENDING",
        approvers: { some: { userId: ctx.id, decision: null } },
      },
      include: {
        submittedBy: { select: { firstName: true, lastName: true, email: true } },
      },
      orderBy: { submittedAt: "desc" },
      take: 8,
    });
  }

  if (canAccess(ctx, "LANDS")) {
    const landCount = await db.landParcel.count({ where: landEntityFilter(ctx) });
    moduleSummaries.push({
      module: "LANDS",
      label: "Lands",
      href: "/lands",
      count: landCount,
    });
  }

  if (canAccess(ctx, "REAL_ESTATE")) {
    try {
      const { ensureRealEstateSchema } = await import("@/lib/db/ensure-real-estate-schema");
      await ensureRealEstateSchema();
      const propertyCount = await db.reProperty.count({
        where: { ...rePropertyEntityFilter(ctx), status: { not: "SOLD" } },
      });
      moduleSummaries.push({
        module: "REAL_ESTATE",
        label: "Real Estate",
        href: "/real-estate",
        count: propertyCount,
      });
    } catch (error) {
      console.error("Real estate dashboard summary failed:", error);
      moduleSummaries.push({
        module: "REAL_ESTATE",
        label: "Real Estate",
        href: "/real-estate",
        count: 0,
        detail: "Schema sync pending",
      });
    }
  }

  if (canAccess(ctx, "CARS")) {
    const vehicles = await db.vehicle.findMany({
      where: carEntityFilter(ctx),
      select: {
        id: true,
        name: true,
        plateNumber: true,
        plateCode: true,
        registrationExpiryDate: true,
        insuranceExpiryDate: true,
      },
    });

    moduleSummaries.push({
      module: "CARS",
      label: "Cars",
      href: "/cars",
      count: vehicles.length,
    });

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 30);

    for (const vehicle of vehicles) {
      for (const [date, label] of [
        [vehicle.registrationExpiryDate, "Registration expiry"],
        [vehicle.insuranceExpiryDate, "Insurance expiry"],
      ] as const) {
        if (!date) continue;
        if (date > horizon) continue;

        const plate = [vehicle.plateCode, vehicle.plateNumber].filter(Boolean).join(" ");
        pushReminder({
          id: vehicle.id + "-" + label,
          kind: "vehicle",
          title: vehicle.name,
          subtitle: label + (plate ? " · " + plate : ""),
          date,
          href: "/cars/" + vehicle.id,
          severity: date < now ? "danger" : "warning",
        });
      }
    }
  }

  if (canAccess(ctx, "COMPANIES")) {
    const companies = await db.registeredCompany.findMany({
      where: companyEntityFilter(ctx),
      select: {
        id: true,
        name: true,
        registrationNumber: true,
        registrationExpiryDate: true,
      },
    });

    moduleSummaries.push({
      module: "COMPANIES",
      label: "Companies",
      href: "/companies",
      count: companies.length,
    });

    const now = new Date();
    const horizon = new Date(now);
    horizon.setDate(horizon.getDate() + 30);

    for (const company of companies) {
      if (!company.registrationExpiryDate) continue;
      if (company.registrationExpiryDate > horizon) continue;

      pushReminder({
        id: company.id + "-registration-expiry",
        kind: "document",
        title: company.name,
        subtitle: "Registration expiry · " + company.registrationNumber,
        date: company.registrationExpiryDate,
        href: "/companies/" + company.id,
        severity: company.registrationExpiryDate < now ? "danger" : "warning",
      });
    }
  }

  if (canAccess(ctx, "PRIVATE_EQUITY")) {
    try {
      await ensurePeSchema();
      const peCompanies = await listPeCompanies(ctx);
      const activeCount = countActivePeCompanies(peCompanies);

      moduleSummaries.push({
        module: "PRIVATE_EQUITY",
        label: "PE / VC Portfolio",
        href: "/portfolio/pe",
        count: activeCount,
        detail: formatPeCarryingDetail(peCompanies) ?? (peCompanies.length > 0 ? `${peCompanies.length} companies` : undefined),
      });
    } catch (error) {
      console.error("PE portfolio summary unavailable:", error);
      moduleSummaries.push({
        module: "PRIVATE_EQUITY",
        label: "PE / VC Portfolio",
        href: "/portfolio/pe",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "FUND_LP")) {
    try {
      await ensureLpFundSchema();
      const commitments = await listLpCommitments(ctx);
      const activeCount = commitments.filter((c) =>
        ACTIVE_LP_COMMITMENT_STATUSES.includes(
          c.status as (typeof ACTIVE_LP_COMMITMENT_STATUSES)[number],
        ),
      ).length;


      const navOmr = await Promise.all(
        commitments.map(async (c) => {
          if (c.latestNav == null) return 0;
          return convertToOmr(c.latestNav, c.commitmentCurrency);
        }),
      ).then((values) => values.reduce((sum, v) => sum + v, 0));

      const { formatOmr } = await import("@/lib/format");

      moduleSummaries.push({
        module: "FUND_LP",
        label: "Fund LP Investments",
        href: "/portfolio/fund-lp",
        count: activeCount,
        detail:
          commitments.length > 0
            ? `${formatOmr(navOmr)} NAV · ${commitments.length} commitment${commitments.length === 1 ? "" : "s"}`
            : undefined,
      });
    } catch (error) {
      console.error("Fund LP portfolio summary unavailable:", error);
      moduleSummaries.push({
        module: "FUND_LP",
        label: "Fund LP Investments",
        href: "/portfolio/fund-lp",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "INSURANCE")) {
    try {
      await ensureInsuranceSchema();
      const policies = await db.insurancePolicy.findMany({
        where: insurancePolicyEntityFilter(ctx),
        select: {
          id: true,
          policyNumber: true,
          insurer: true,
          expiryDate: true,
          status: true,
        },
      });

      const active = policies.filter(
        (p) => resolvePolicyStatus(p.status, p.expiryDate) !== "EXPIRED" && p.status !== "CANCELLED",
      );
      const expiring = policies.filter((p) => isExpiringWithinDays(p.expiryDate, 30));

      moduleSummaries.push({
        module: "INSURANCE",
        label: "Insurance Register",
        href: "/documents/insurance",
        count: active.length,
        detail: expiring.length
          ? `${expiring.length} expiring within 30 days`
          : policies.length > 0
            ? `${policies.length} policies`
            : undefined,
      });

      for (const policy of expiring) {
        if (!policy.expiryDate) continue;
        const effectiveStatus = resolvePolicyStatus(policy.status, policy.expiryDate);
        pushReminder({
          id: `insurance-${policy.id}`,
          kind: "document",
          title: policy.policyNumber,
          subtitle: `${policy.insurer} · Insurance expiry`,
          date: policy.expiryDate,
          href: `/documents/insurance/${policy.id}`,
          severity: effectiveStatus === "EXPIRED" ? "danger" : "warning",
        });
      }
    } catch (error) {
      console.error("Insurance register summary unavailable:", error);
      moduleSummaries.push({
        module: "INSURANCE",
        label: "Insurance Register",
        href: "/documents/insurance",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "FAMILY_MEMBERS")) {
    try {
      await ensureFamilySchema();
      const members = await db.familyMember.findMany({
        where: { ...familyMemberFilter(ctx), deceased: false },
        select: {
          id: true,
          fullName: true,
          idType: true,
          idExpiryDate: true,
          kycStatus: true,
          isBeneficiary: true,
        },
      });

      const kycExpiring = members.filter(
        (m) =>
          m.idExpiryDate &&
          isInFamilyExpiryReminderWindow(m.idExpiryDate, { idType: m.idType }),
      );

      moduleSummaries.push({
        module: "FAMILY_MEMBERS",
        label: "Family Members",
        href: "/family/members",
        count: members.length,
        detail: kycExpiring.length
          ? `${kycExpiring.length} ID renewal reminder${kycExpiring.length === 1 ? "" : "s"} active`
          : undefined,
      });

      for (const member of kycExpiring) {
        if (!member.idExpiryDate) continue;
        const passport = isPassportIdType(member.idType);
        pushReminder({
          id: `family-kyc-${member.id}`,
          kind: "document",
          title: member.fullName,
          subtitle: passport ? "Passport renewal reminder" : "Family member ID expiry",
          date: familyExpiryReminderCalendarDate(member.idExpiryDate, { idType: member.idType }),
          href: `/family/members/${member.id}`,
          severity: member.idExpiryDate < new Date() ? "danger" : "warning",
        });
      }
    } catch (error) {
      console.error("Family members summary unavailable:", error);
      moduleSummaries.push({
        module: "FAMILY_MEMBERS",
        label: "Family Members",
        href: "/family/members",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "SUCCESSION")) {
    try {
      await ensureFamilySchema();
      const plans = await db.successionPlan.findMany({
        where: successionPlanFilter(ctx),
        select: {
          id: true,
          title: true,
          status: true,
          nextReviewDate: true,
          checklistItems: { select: { isComplete: true } },
        },
      });

      const reviewDue = plans.filter(
        (p) => p.status !== "COMPLETE" && p.nextReviewDate && p.nextReviewDate <= new Date(),
      );
      const incomplete = plans.filter((p) => {
        if (p.checklistItems.length === 0) return false;
        return p.checklistItems.some((item) => !item.isComplete);
      });

      moduleSummaries.push({
        module: "SUCCESSION",
        label: "Succession & Estate",
        href: "/family/succession",
        count: plans.length,
        detail: reviewDue.length
          ? `${reviewDue.length} review${reviewDue.length === 1 ? "" : "s"} due`
          : incomplete.length
            ? `${incomplete.length} plan${incomplete.length === 1 ? "" : "s"} incomplete`
            : undefined,
      });

      for (const plan of reviewDue) {
        if (!plan.nextReviewDate) continue;
        pushReminder({
          id: `succession-review-${plan.id}`,
          kind: "document",
          title: plan.title,
          subtitle: "Succession plan review due",
          date: plan.nextReviewDate,
          href: `/family/succession/${plan.id}`,
          severity: "warning",
        });
      }
    } catch (error) {
      console.error("Succession planning summary unavailable:", error);
      moduleSummaries.push({
        module: "SUCCESSION",
        label: "Succession & Estate",
        href: "/family/succession",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "CONTACTS")) {
    try {
      await ensureContactsSchema();
      const contacts = await db.directoryContact.findMany({
        where: { ...contactEntityFilter(ctx), isActive: true },
        select: {
          id: true,
          fullName: true,
          organization: true,
          nextFollowUpDate: true,
        },
      });

      const followUpsDue = contacts.filter((c) => isFollowUpDueWithinDays(c.nextFollowUpDate, 14));

      moduleSummaries.push({
        module: "CONTACTS",
        label: "Contacts Directory",
        href: "/contacts",
        count: contacts.length,
        detail: followUpsDue.length
          ? `${followUpsDue.length} follow-up${followUpsDue.length === 1 ? "" : "s"} within 14 days`
          : undefined,
      });

      for (const contact of followUpsDue) {
        if (!contact.nextFollowUpDate) continue;
        pushReminder({
          id: `contact-follow-up-${contact.id}`,
          kind: "document",
          title: contact.fullName,
          subtitle: contact.organization
            ? `${contact.organization} · Contact follow-up`
            : "Contact follow-up",
          date: contact.nextFollowUpDate,
          href: `/contacts/${contact.id}`,
          severity: contact.nextFollowUpDate < new Date() ? "danger" : "warning",
        });
      }
    } catch (error) {
      console.error("Contacts directory summary unavailable:", error);
      moduleSummaries.push({
        module: "CONTACTS",
        label: "Contacts Directory",
        href: "/contacts",
        count: 0,
        detail: "Database migration pending",
      });
    }
  }

  if (canAccess(ctx, "DOCUMENTS")) {
    const documents = await db.document.findMany({
      where: documentFilter(ctx),
      select: {
        id: true,
        name: true,
        status: true,
        expiryDate: true,
        category: true,
      },
    });

    const expiringDocs = documents.filter(
      (doc) =>
        doc.status === "EXPIRING_SOON" ||
        doc.status === "EXPIRED" ||
        (doc.expiryDate && daysUntil(doc.expiryDate) <= 30),
    );

    moduleSummaries.push({
      module: "DOCUMENTS",
      label: "Documents",
      href: "/documents",
      count: documents.length,
      detail: expiringDocs.length ? expiringDocs.length + " need attention" : undefined,
    });

    for (const doc of expiringDocs) {
      pushReminder({
        id: "doc-" + doc.id,
        kind: "document",
        title: doc.name,
        subtitle: doc.status === "EXPIRED" ? "Expired document" : "Document expiring soon",
        date: doc.expiryDate,
        href: "/documents",
        severity: doc.status === "EXPIRED" ? "danger" : "warning",
      });
    }
  }

  if (canAccess(ctx, "ASSETS")) {
    try {
      const { ensurePublicMarketsSchema } = await import("@/lib/db/ensure-public-markets-schema");
      await ensurePublicMarketsSchema();

      const publicHoldingCount = await db.publicEquityHolding.count({
        where: { asset: assetEntityFilter(ctx) },
      });

      moduleSummaries.push({
        module: "PUBLIC_MARKETS",
        label: "Public Markets",
        href: "/portfolio/public-markets",
        count: publicHoldingCount,
        detail: publicHoldingCount > 0 ? "Listed equities" : undefined,
      });
    } catch (error) {
      console.error("Public markets summary unavailable:", error);
    }
  }

  if (canAccess(ctx, "EXPENSES")) {
    const expenses = await db.expense.findMany({
      where: {
        ...expenseEntityFilter(ctx),
        status: { in: ["PENDING", "OVERDUE"] },
      },
      select: {
        id: true,
        title: true,
        status: true,
        dueDate: true,
        amount: true,
        currency: true,
      },
      orderBy: { dueDate: "asc" },
      take: 20,
    });

    const pendingCount = await db.expense.count({
      where: {
        ...expenseEntityFilter(ctx),
        status: { in: ["PENDING", "OVERDUE"] },
      },
    });

    moduleSummaries.push({
      module: "EXPENSES",
      label: "Expenses",
      href: "/expenses",
      count: pendingCount,
      detail: pendingCount ? "Pending or overdue" : "All paid",
    });

    for (const expense of expenses) {
      pushReminder({
        id: "expense-" + expense.id,
        kind: "expense",
        title: expense.title,
        subtitle: expense.status === "OVERDUE" ? "Overdue payment" : "Upcoming payment",
        date: expense.dueDate,
        href: "/expenses",
        severity: expense.status === "OVERDUE" ? "danger" : "warning",
      });
    }
  }

  if (useCalendarReminders) {
    const { getDashboardCalendarReminders } = await import("@/lib/data/calendar");
    const { KIND_LABELS } = await import("@/lib/calendar/date-ranges");
    const calendarReminders = await getDashboardCalendarReminders(ctx);

    for (const item of calendarReminders) {
      reminders.push({
        id: item.id,
        kind: KIND_LABELS[item.kind as keyof typeof KIND_LABELS] ?? item.kind,
        title: item.title,
        subtitle: item.subtitle,
        date: item.date,
        href: item.href,
        severity: item.severity,
      });
    }

    moduleSummaries.push({
      module: "CALENDAR",
      label: "Calendar",
      href: "/calendar",
      count: calendarReminders.length,
      detail: calendarReminders.length ? "Upcoming deadlines" : "Nothing due soon",
    });
  }

  reminders.sort((a, b) => {
    if (!a.date && !b.date) return 0;
    if (!a.date) return 1;
    if (!b.date) return -1;
    return a.date.getTime() - b.date.getTime();
  });

  let netWorthTrend: NetWorthTrend | null = null;

  if (canAccess(ctx, "ASSETS")) {
    const rollup = await getPortfolioRollup(ctx);
    rollup.portfolioMap.forEach((amount, currency) => portfolioMap.set(currency, amount));
    rollup.liabilityMap.forEach((amount, currency) => liabilityMap.set(currency, amount));
    rollup.categoryMap.forEach((entry, category) => categoryMap.set(category, entry));
    rollup.assetValuesById.forEach((value, id) => assetValuesById.set(id, value));
    activeAssetCount = rollup.activeAssetCount;

    const assetsSummary = moduleSummaries.find((item) => item.module === "ASSETS");
    if (assetsSummary) {
      assetsSummary.count = rollup.assetCount;
      assetsSummary.detail = `${rollup.activeAssetCount} active`;
    }

    if (rollup.portfolioTotalOmr > 0 || rollup.liabilityTotalOmr > 0) {
      netWorthTrend = await getNetWorthTrend(ctx, rollup);
    }
  }

  const portfolioTotals = mapToTotals(portfolioMap);
  const liabilityTotals = mapToTotals(liabilityMap);
  const portfolioTotalOmr = await consolidateMapToOmr(portfolioMap);
  const liabilityTotalOmr = await consolidateMapToOmr(liabilityMap);
  const categoryBreakdown = [...categoryMap.entries()]
    .map(([category, data]) => ({
      category,
      label: categoryLabel(category),
      count: data.count,
      totals: mapToTotals(data.totals),
    }))
    .sort((a, b) => {
      const aTotal = a.totals.reduce((sum, t) => sum + t.amount, 0);
      const bTotal = b.totals.reduce((sum, t) => sum + t.amount, 0);
      return bTotal - aTotal;
    });
  const allocationSlices = await buildAllocationSlices(categoryMap, portfolioTotalOmr);
  const currencyAllocationSlices = await buildCurrencyAllocationSlices(portfolioMap, portfolioTotalOmr);
  const portfolioPerformance = await getPortfolioPerformance(ctx, {
    period: options.performancePeriod,
  });

  return {
    portfolioTotals,
    liabilityTotals,
    netWorthTotals: subtractTotals(portfolioTotals, liabilityTotals),
    portfolioTotalOmr,
    netWorthTotalOmr: portfolioTotalOmr - liabilityTotalOmr,
    activeAssetCount,
    reminderCount: reminders.length,
    categoryBreakdown,
    allocationSlices,
    currencyAllocationSlices,
    portfolioPerformance,
    netWorthTrend,
    moduleSummaries,
    reminders: reminders.slice(0, 12),
    recentExits,
    exitAnalytics,
    pendingProposals,
  };
}

export function formatCurrencyTotals(totals: CurrencyTotal[]): string {
  if (totals.length === 0) return "—";
  return totals
    .map(({ currency, amount }) =>
      new Intl.NumberFormat("en-OM", {
        style: "currency",
        currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(amount),
    )
    .join(" · ");
}
