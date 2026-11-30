import { fetchMorningFinanceSnapshot, fetchTaiwanMarketReport } from "../src/tools/financeData";
import { createStockBriefingFlexMessage } from "../src/line/templates";
import { fetchTrendingGitHubRepos } from "../src/cron/githubBriefing";
import { NeedleClassifier } from "../src/classifier/needle";
import type { Env } from "../src/types/env";

export async function testCronAndMarketBriefings(): Promise<void> {
  console.log("▶ Testing Cron Briefings, Market Data & GitHub Ingestion...");

  // 1. Test US Stocks & Crypto Snapshot
  const finance = await fetchMorningFinanceSnapshot();
  console.log(`  ✔ US Stocks fetched: ${finance.usStocks.length} symbols, Crypto fetched: ${finance.crypto.length} coins`);
  if (finance.crypto.length === 0) {
    throw new Error("Crypto quote fetch failed!");
  }
  for (const c of finance.crypto) {
    console.log(`     • ${c.name} (${c.symbol}): $${c.priceUsd.toLocaleString()} USD (${c.changePercent24h >= 0 ? "+" : ""}${c.changePercent24h}%)`);
  }

  // 2. Test Taiwan Stock Market & Institutional Report (TWSE + TAIFEX)
  const twReport = await fetchTaiwanMarketReport();
  console.log(`  ✔ Taiwan Market Report (${twReport.tradingDate}): ${twReport.quotes.length} symbols, Turnover: ${twReport.turnoverBillion} 億`);
  for (const s of twReport.quotes) {
    console.log(`     • ${s.name} (${s.symbol}): ${s.price} (${s.change >= 0 ? "+" : ""}${s.change} / ${s.changePercent >= 0 ? "+" : ""}${s.changePercent}%)`);
  }
  if (twReport.institutionalCash) {
    const c = twReport.institutionalCash;
    console.log(`     • 三大法人現貨(億): 外資 ${c.foreignNetBillion} | 投信 ${c.trustNetBillion} | 自營 ${c.dealerTotalBillion} | 合計 ${c.totalNetBillion}`);
  }
  if (twReport.institutionalFutures) {
    const f = twReport.institutionalFutures;
    console.log(`     • 台指期未平倉(口): 外資 ${f.foreignNetOi} (${f.foreignOiChange >= 0 ? "+" : ""}${f.foreignOiChange}) | 投信 ${f.trustNetOi}`);
  }
  const stockFlex = createStockBriefingFlexMessage({
    dateStr: twReport.tradingDate,
    timeStr: "15:30",
    quotes: twReport.quotes,
    summary: "• 測試摘要",
    report: twReport
  });
  if (stockFlex.type !== "flex") {
    throw new Error("Stock briefing Flex card malformed!");
  }

  // 3. Test GitHub Trending Repos
  const { repos, config } = await fetchTrendingGitHubRepos();
  console.log(`  ✔ GitHub Trending Repos fetched (${config.dayName}：${config.themeTitle}): ${repos.length} repos`);
  if (repos.length === 0) {
    throw new Error("GitHub trending repos fetch failed!");
  }
  for (const r of repos.slice(0, 3)) {
    console.log(`     • ⭐ ${r.stars.toLocaleString()} | ${r.name} (${r.language}) [${r.velocityBadge || "無"}]: ${r.description.slice(0, 30)}…`);
  }

  // 4. Test Needle Intent Routing for Briefing Commands
  const mockEnv: Env = {
    LINE_CHANNEL_SECRET: "s",
    LINE_CHANNEL_ACCESS_TOKEN: "t",
    GEMINI_API_KEY: "k"
  };
  const classifier = new NeedleClassifier(mockEnv);

  const route1 = await classifier.classify("我想看每日晨報");
  if (route1.tool !== "briefing_morning") {
    throw new Error(`Expected briefing_morning, got ${route1.tool}`);
  }
  console.log(`  ✔ '我想看每日晨報' -> ${route1.tool}`);

  const route2 = await classifier.classify("台股今天收盤如何？");
  if (route2.tool !== "briefing_stock") {
    throw new Error(`Expected briefing_stock, got ${route2.tool}`);
  }
  console.log(`  ✔ '台股今天收盤如何？' -> ${route2.tool}`);

  const route3 = await classifier.classify("看今天 github 熱點專案");
  if (route3.tool !== "briefing_github") {
    throw new Error(`Expected briefing_github, got ${route3.tool}`);
  }
  console.log(`  ✔ '看今天 github 熱點專案' -> ${route3.tool}`);

  const routeMcp = await classifier.classify("推薦 MCP");
  if (routeMcp.tool !== "briefing_github" || routeMcp.arguments.topic !== "mcp") {
    throw new Error(`Expected briefing_github with topic mcp, got ${routeMcp.tool}`);
  }
  console.log(`  ✔ '推薦 MCP' -> ${routeMcp.tool} (topic: ${routeMcp.arguments.topic})`);

  const routeAgent = await classifier.classify("推薦 agent");
  if (routeAgent.tool !== "briefing_github" || routeAgent.arguments.topic !== "ai-agents") {
    throw new Error(`Expected briefing_github with topic ai-agents, got ${routeAgent.tool}`);
  }
  console.log(`  ✔ '推薦 agent' -> ${routeAgent.tool} (topic: ${routeAgent.arguments.topic})`);

  console.log("✅ Cron & Market Briefings tests passed!\n");
}
