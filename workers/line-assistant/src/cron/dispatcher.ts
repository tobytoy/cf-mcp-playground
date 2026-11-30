import type { Env } from "../types/env";
import { executeMorningBriefing } from "./morningBriefing";
import { executeStockBriefing } from "./stockBriefing";
import { executeGithubBriefing } from "./githubBriefing";

/**
 * Main dispatcher for Cloudflare Workers Cron triggers.
 */
export async function handleScheduledEvent(cronSchedule: string, env: Env): Promise<void> {
  console.log(`[CronDispatcher] Triggered by cron schedule: "${cronSchedule}"`);
  const parts = cronSchedule.trim().split(/\s+/);
  const hourUtc = parts[1];

  // 1. Morning Briefing: 0 23 * * * (07:00 AM Taiwan Time UTC+8)
  if (hourUtc === "23") {
    console.log("[CronDispatcher] Executing Morning Briefing (07:00 TW)...");
    await executeMorningBriefing(env);
    return;
  }

  // 2. Taiwan Stock & Institutional Investors Closing: 30 7 * * 1-5 (15:30 PM Taiwan Time UTC+8)
  // Also backward-compatible with 0 7 * * 1-5 (15:00 TW)
  if (hourUtc === "7") {
    console.log("[CronDispatcher] Executing Taiwan Stock & Institutional Closing (15:30 TW)...");
    await executeStockBriefing(env);
    return;
  }

  // 3. GitHub Trending: 0 11 * * * (19:00 PM Taiwan Time UTC+8)
  if (hourUtc === "11") {
    console.log("[CronDispatcher] Executing GitHub Trending (19:00 TW)...");
    await executeGithubBriefing(env);
    return;
  }

  console.warn(`[CronDispatcher] Unrecognized cron schedule "${cronSchedule}", falling back to Morning Briefing.`);
  await executeMorningBriefing(env);
}
