import { NextResponse } from "next/server";
import { CRON_JOB_NAMES, runCronJob } from "@/lib/cron/jobs";
import { isAuthorizedCronRequest } from "@/lib/cron/verify";

export const maxDuration = 120;

export async function GET(
  request: Request,
  context: { params: Promise<{ job: string }> },
) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { job } = await context.params;
  if (!(CRON_JOB_NAMES as readonly string[]).includes(job)) {
    return NextResponse.json({ error: "Unknown cron job." }, { status: 404 });
  }

  return runCronJob(job);
}
