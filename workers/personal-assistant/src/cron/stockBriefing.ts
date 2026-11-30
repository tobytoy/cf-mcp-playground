import type { Env } from "../types/env";
import { LineClient } from "../line/client";
import { fetchTaiwanMarketReport, type TaiwanMarketReport } from "../tools/financeData";
import { executeTavilySearch } from "../tools/search";
import { createStockBriefingFlexMessage } from "../line/templates";
import { getTaiwanDateOnly, getTaiwanShortTime } from "../utils/time";
import { DiscordLogger } from "../tools/discordLogger";

function buildGroundTruthContext(report: TaiwanMarketReport): string {
  const t = report.taiex;
  const dirWord = t.change > 0 ? "上漲" : t.change < 0 ? "下跌" : "持平";
  const lines: string[] = [
    `• 實際交易日期：${report.tradingDate}${report.isMarketOpenToday ? "" : "（今日休市，此為最近交易日數據）"}`,
    `• 加權指數收盤：${t.price.toLocaleString("en-US")} 點，較前一交易日${dirWord} ${Math.abs(t.change).toLocaleString("en-US")} 點（${t.change >= 0 ? "+" : ""}${t.changePercent.toFixed(2)}%），成交金額 ${report.turnoverBillion} 億元`
  ];

  if (report.breadth) {
    const b = report.breadth;
    lines.push(`• 上市漲跌家數：上漲 ${b.upCount} 家（漲停 ${b.limitUpCount} 家）、下跌 ${b.downCount} 家（跌停 ${b.limitDownCount} 家）、持平 ${b.unchangedCount} 家`);
  }

  const stockSummary = report.quotes
    .filter((q) => q.symbol !== "^TWII")
    .map((q) => `${q.name}(${q.symbol}) 收 ${q.price}（${q.change > 0 ? "漲 +" : q.change < 0 ? "跌 " : "平 "}${q.change} / ${q.change >= 0 ? "+" : ""}${q.changePercent.toFixed(2)}%）`)
    .join("、");
  if (stockSummary) {
    lines.push(`• 權值股收盤：${stockSummary}`);
  }

  if (report.institutionalCash) {
    const c = report.institutionalCash;
    const fmt = (v: number) => (v > 0 ? `買超 +${v.toFixed(2)} 億元` : v < 0 ? `賣超 ${v.toFixed(2)} 億元` : "持平 0 億元");
    lines.push(
      `• 證交所三大法人現貨買賣超：外資及陸資 ${fmt(c.foreignNetBillion)}、投信 ${fmt(c.trustNetBillion)}、自營商合計 ${fmt(c.dealerTotalBillion)}（自行 ${c.dealerSelfBillion >= 0 ? "+" : ""}${c.dealerSelfBillion.toFixed(2)} 億／避險 ${c.dealerHedgeBillion >= 0 ? "+" : ""}${c.dealerHedgeBillion.toFixed(2)} 億），三大法人合計 ${fmt(c.totalNetBillion)}`
    );
  }

  if (report.institutionalFutures) {
    const f = report.institutionalFutures;
    lines.push(
      `• 期交所台指期未平倉淨口數：外資 ${f.foreignNetOi >= 0 ? "淨多單 +" : "淨空單 "}${f.foreignNetOi.toLocaleString("en-US")} 口（較前日 ${f.foreignOiChange >= 0 ? "+" : ""}${f.foreignOiChange.toLocaleString("en-US")} 口）、投信 ${f.trustNetOi >= 0 ? "+" : ""}${f.trustNetOi.toLocaleString("en-US")} 口（較前日 ${f.trustOiChange >= 0 ? "+" : ""}${f.trustOiChange.toLocaleString("en-US")} 口）、自營商 ${f.dealerNetOi >= 0 ? "+" : ""}${f.dealerNetOi.toLocaleString("en-US")} 口`
    );
  }

  if (report.topStocks) {
    const ts = report.topStocks;
    const fmtTop = (arr: Array<{ name: string; netLots: number }>) =>
      arr.map((i) => `${i.name}(${i.netLots > 0 ? "+" : ""}${i.netLots.toLocaleString("en-US")}張)`).join("、");
    if (ts.foreignBuy.length > 0) lines.push(`• 外資買超前茅：${fmtTop(ts.foreignBuy)}`);
    if (ts.foreignSell.length > 0) lines.push(`• 外資賣超前茅：${fmtTop(ts.foreignSell)}`);
    if (ts.trustBuy.length > 0) lines.push(`• 投信買超前茅：${fmtTop(ts.trustBuy)}`);
  }

  return lines.join("\n");
}

function buildFallbackSummary(report: TaiwanMarketReport): string {
  const t = report.taiex;
  const dirWord = t.change > 0 ? "收紅上漲" : t.change < 0 ? "收黑下跌" : "平盤作收";
  const bullets: string[] = [
    `• 大盤加權指數終場${dirWord} ${Math.abs(t.change).toLocaleString("en-US")} 點（${t.change >= 0 ? "+" : ""}${t.changePercent.toFixed(2)}%），收在 ${t.price.toLocaleString("en-US")} 點，成交量 ${report.turnoverBillion} 億元。`
  ];
  if (report.institutionalCash) {
    const c = report.institutionalCash;
    bullets.push(
      `• 現貨籌碼方面，外資${c.foreignNetBillion >= 0 ? `買超 ${c.foreignNetBillion}` : `賣超 ${Math.abs(c.foreignNetBillion)}`} 億元，投信${c.trustNetBillion >= 0 ? `買超 ${c.trustNetBillion}` : `賣超 ${Math.abs(c.trustNetBillion)}`} 億元，自營商${c.dealerTotalBillion >= 0 ? `買超 ${c.dealerTotalBillion}` : `賣超 ${Math.abs(c.dealerTotalBillion)}`} 億元。`
    );
  }
  if (report.institutionalFutures) {
    const f = report.institutionalFutures;
    bullets.push(
      `• 期貨部位方面，外資台指期未平倉為${f.foreignNetOi >= 0 ? `淨多單 ${f.foreignNetOi.toLocaleString("en-US")}` : `淨空單 ${Math.abs(f.foreignNetOi).toLocaleString("en-US")}`} 口（今日變動 ${f.foreignOiChange >= 0 ? "+" : ""}${f.foreignOiChange.toLocaleString("en-US")} 口）。`
    );
  }
  return bullets.join("\n");
}

export async function executeStockBriefing(env: Env, customUserId?: string): Promise<boolean> {
  const userId = customUserId || env.ALLOWED_USER_ID?.split(",")[0]?.trim();
  if (!userId) {
    console.warn("[StockBriefing] No user ID configured, skipping push.");
    return false;
  }

  const lineClient = new LineClient(env.LINE_CHANNEL_ACCESS_TOKEN);
  const discord = new DiscordLogger(env.DISCORD_WEBHOOK_URL, env.PERSONAL_KV);
  const dateStr = getTaiwanDateOnly();
  const timeStr = getTaiwanShortTime();

  console.log(`[StockBriefing] Starting Taiwan stock & institutional briefing at ${dateStr} ${timeStr}...`);

  await discord.sendInfo(
    `📈 台股收盤與法人快報開始執行 ${dateStr} ${timeStr}`,
    "正在串接證交所(TWSE)與期交所(TAIFEX)官方盤後數據及法人動向...",
    [],
    true
  );

  try {
    // 1. 先抓取證交所與期交所 100% 官方基準數據
    const report = await fetchTaiwanMarketReport();
    const groundTruth = buildGroundTruthContext(report);

    // 2. 以明確交易日期查詢當日盤後新聞，並用官方基準數據嚴格錨定 AI 摘要（徹底杜絕漲跌說反）
    const [year, month, day] = report.tradingDate.split("/");
    const searchQuery = `${year}年${Number(month)}月${Number(day)}日 台股收盤 三大法人 外資 投信 強勢族群 盤後解析`;
    const summaryPrompt = `以下是台灣證交所與期交所剛公布的【官方鐵證基準數據（100% 真實，嚴禁違背）】：
${groundTruth}

請結合上方官方基準數據與下方當日財經新聞補充素材，以繁體中文（台灣，zh-TW）整理出 4～6 條精煉盤後重點：
1. 每條以「• 」開頭，約 30～50 字，不要加開場白、標題或結語。
2. 指數漲跌方向、點數、個股漲跌與三大法人買賣超金額「必須 100% 與上方官方基準數據完全一致」！若下方網路新聞出現前一日或矛盾數字，一律忽略剔除，嚴禁把上漲說成下跌、或把下跌說成上漲！
3. 重點涵蓋：(1) 大盤量價結構與權值股表現、(2) 外資／投信／自營商現貨與期貨多空操作解讀、(3) 今日盤面強弱勢焦點族群與資金流向、(4) 後市關鍵觀察指標。`;

    const marketAnalysis = await executeTavilySearch(
      searchQuery,
      env.TAVILY_API_KEY,
      env.GEMINI_API_KEY,
      summaryPrompt,
      { topic: "news", days: 2 }
    );

    const finalSummary =
      marketAnalysis.summary && !marketAnalysis.summary.startsWith("已為您搜尋")
        ? marketAnalysis.summary
        : buildFallbackSummary(report);

    await discord.sendInfo(
      "📦 台股與三大法人資料抓取完成",
      [
        `**交易日**：${report.tradingDate}（成交 ${report.turnoverBillion} 億）`,
        `**報價**：${report.quotes.map((q) => `${q.name} ${q.price} (${q.change >= 0 ? "▲+" : "▼"}${q.change} / ${q.changePercent.toFixed(2)}%)`).join("　")}`,
        report.institutionalCash
          ? `**三大法人**：外資 ${report.institutionalCash.foreignNetBillion}億｜投信 ${report.institutionalCash.trustNetBillion}億｜自營 ${report.institutionalCash.dealerTotalBillion}億｜合計 ${report.institutionalCash.totalNetBillion}億`
          : "**三大法人**：尚未公布",
        `**盤後摘要**（前 80 字）：${finalSummary.slice(0, 80)}…`
      ].join("\n"),
      [],
      true
    );

    const flexMessage = createStockBriefingFlexMessage({
      dateStr,
      timeStr,
      quotes: report.quotes,
      summary: finalSummary,
      report
    });

    let success = await lineClient.push(userId, flexMessage);
    if (!success) {
      console.warn("[StockBriefing] Flex push failed, falling back to plain text push...");
      success = await lineClient.push(userId, {
        type: "text",
        text: `📈 【台股收盤與法人快報 ${report.tradingDate}】\n\n${groundTruth}\n\n💡 盤面焦點：\n${finalSummary}`
      });
    }
    console.log(`[StockBriefing] Push result to ${userId}: ${success ? "SUCCESS" : "FAILED"}`);

    await discord.sendInfo(
      success ? "✅ 台股快報推送成功" : "❌ 台股快報推送失敗",
      `LINE push → \`${userId}\`　結果：${success ? "SUCCESS" : "FAILED"}`,
      [],
      true
    );

    return success;
  } catch (error) {
    console.error("[StockBriefing] Execution failed:", error);
    await discord.sendError("台股快報執行失敗", error instanceof Error ? error : String(error));
    await lineClient.push(userId, {
      type: "text",
      text: `📈 台股盤後總結推播異常：${error instanceof Error ? error.message : String(error)}`
    });
    return false;
  }
}
