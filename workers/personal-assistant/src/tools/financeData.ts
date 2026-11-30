import { getTaiwanDateParts } from "../utils/time";

export interface MarketQuote {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volumeLots?: number; // 成交張數 (台股個股)
}

export interface CryptoQuote {
  symbol: string;
  name: string;
  priceUsd: number;
  priceTwd: number;
  changePercent24h: number;
}

export interface GlobalFinanceSummary {
  usStocks: MarketQuote[];
  twStocks: MarketQuote[];
  crypto: CryptoQuote[];
}

export interface InstitutionalCashFlow {
  date: string;                // YYYY/MM/DD
  foreignNetBillion: number;   // 外資及陸資買賣超 (億元)
  trustNetBillion: number;     // 投信買賣超 (億元)
  dealerSelfBillion: number;   // 自營商自行買賣 (億元)
  dealerHedgeBillion: number;  // 自營商避險 (億元)
  dealerTotalBillion: number;  // 自營商合計 (億元)
  totalNetBillion: number;     // 三大法人合計買賣超 (億元)
}

export interface InstitutionalFuturesPosition {
  date: string;                // YYYY/MM/DD
  foreignNetOi: number;        // 外資台指期未平倉淨口數
  foreignOiChange: number;     // 外資未平倉淨口數較前日增減
  trustNetOi: number;          // 投信台指期未平倉淨口數
  trustOiChange: number;       // 投信未平倉較前日增減
  dealerNetOi: number;         // 自營商台指期未平倉淨口數
  dealerOiChange: number;      // 自營商未平倉較前日增減
}

export interface StockRankItem {
  code: string;
  name: string;
  netLots: number;             // 買賣超張數 (正=買超, 負=賣超)
}

export interface InstitutionalTopStocks {
  date: string;                // YYYY/MM/DD
  foreignBuy: StockRankItem[];
  foreignSell: StockRankItem[];
  trustBuy: StockRankItem[];
  trustSell: StockRankItem[];
}

export interface MarketBreadth {
  upCount: number;
  limitUpCount: number;
  downCount: number;
  limitDownCount: number;
  unchangedCount: number;
}

export interface TaiwanMarketReport {
  tradingDate: string;         // 實際交易日 YYYY/MM/DD
  isMarketOpenToday: boolean;  // 今日是否為開盤交易日
  isIntraday: boolean;         // 是否為盤中尚未收盤
  taiex: MarketQuote;          // 加權指數 (精確對齊證交所官方收盤與漲跌點數)
  turnoverBillion: number;     // 大盤成交金額 (億元)
  breadth?: MarketBreadth;     // 上市股票漲跌家數
  quotes: MarketQuote[];       // 包含加權指數與重點權值股/ETF
  institutionalCash?: InstitutionalCashFlow;       // 證交所三大法人現貨買賣超 (15:00~15:10 出爐)
  institutionalFutures?: InstitutionalFuturesPosition; // 期交所台指期三大法人未平倉 (15:15 出爐)
  topStocks?: InstitutionalTopStocks;              // 證交所外資/投信買賣超排行 (約 16:00 出爐)
}

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*"
};

function parseCleanNumber(raw: string | number | undefined | null): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/<[^>]*>/g, "")
    .replace(/,/g, "")
    .replace(/X/gi, "") // TWSE 除權息無漲跌標記 "X0.00"
    .replace(/\+/g, "")
    .trim();
  if (!cleaned || cleaned === "-" || cleaned === "--" || cleaned === "---") return 0;
  const val = Number(cleaned);
  return Number.isFinite(val) ? val : 0;
}

function rocSlashToAdSlash(rocDate: string): string {
  const parts = rocDate.trim().split("/");
  if (parts.length !== 3) return rocDate.trim();
  const adYear = Number(parts[0]) + 1911;
  return `${adYear}/${parts[1].padStart(2, "0")}/${parts[2].padStart(2, "0")}`;
}

function compactToSlash(compact: string): string {
  const s = compact.trim();
  if (s.length !== 8) return s;
  return `${s.slice(0, 4)}/${s.slice(4, 6)}/${s.slice(6, 8)}`;
}

/**
 * Fetch stock quotes via Yahoo Finance public chart API.
 * Uses range=5d and derives true previous session close from indicators.quote[0].close
 * to avoid Yahoo Finance's notorious chartPreviousClose session-shift bug on range=1d.
 */
export async function fetchStockQuote(symbol: string, displayName: string): Promise<MarketQuote | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) return null;

    const data = (await res.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          meta?: {
            regularMarketPrice?: number;
            regularMarketTime?: number;
            previousClose?: number;
            chartPreviousClose?: number;
          };
          indicators?: {
            quote?: Array<{
              close?: Array<number | null>;
            }>;
          };
        }>;
      };
    };

    const result = data.chart?.result?.[0];
    const meta = result?.meta;
    if (!meta || typeof meta.regularMarketPrice !== "number") return null;

    const price = meta.regularMarketPrice;
    const rawCloses = result?.indicators?.quote?.[0]?.close || [];
    const timestamps = result?.timestamp || [];

    // Pair valid timestamps & closes
    const validPoints: Array<{ ts: number; close: number }> = [];
    for (let i = 0; i < rawCloses.length; i++) {
      const c = rawCloses[i];
      if (typeof c === "number" && Number.isFinite(c)) {
        validPoints.push({ ts: timestamps[i] || 0, close: c });
      }
    }

    let prevClose = meta.previousClose || price;
    if (validPoints.length >= 2) {
      const lastPt = validPoints[validPoints.length - 1];
      const mktTime = meta.regularMarketTime || lastPt.ts;
      // If regularMarketTime is within 20 hours of the last daily bar, lastPt is today's session -> second-to-last is true previous close
      if (Math.abs(mktTime - lastPt.ts) < 20 * 3600) {
        prevClose = validPoints[validPoints.length - 2].close;
      } else {
        // Otherwise regularMarketPrice is a newer session not yet appended to daily bars -> lastPt is previous close
        prevClose = lastPt.close;
      }
    } else if (typeof meta.previousClose === "number" && meta.previousClose > 0) {
      prevClose = meta.previousClose;
    } else if (typeof meta.chartPreviousClose === "number" && meta.chartPreviousClose > 0) {
      prevClose = meta.chartPreviousClose;
    }

    const change = price - prevClose;
    const changePercent = prevClose ? (change / prevClose) * 100 : 0;

    return {
      symbol,
      name: displayName,
      price: Number(price.toFixed(2)),
      change: Number(change.toFixed(2)),
      changePercent: Number(changePercent.toFixed(2))
    };
  } catch (err) {
    console.warn(`[FinanceData] Failed to fetch quote for ${symbol}:`, err);
    return null;
  }
}

/**
 * Fetch TWSE Real-Time / Closing MIS API as live intraday source & backup.
 */
async function fetchTwseMisQuotes(codes: string[]): Promise<Map<string, { date: string; price: number; prevClose: number; name: string }>> {
  const map = new Map<string, { date: string; price: number; prevClose: number; name: string }>();
  try {
    const exCh = codes.map((c) => `tse_${c}.tw`).join("|");
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(exCh)}&json=1&delay=0`;
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(6000)
    });
    if (!res.ok) return map;

    const data = (await res.json()) as {
      msgArray?: Array<{
        c?: string;
        n?: string;
        d?: string;
        y?: string;
        z?: string;
        pz?: string;
        b?: string;
        a?: string;
      }>;
    };

    for (const item of data.msgArray || []) {
      const code = item.c?.trim();
      if (!code) continue;
      const prevClose = parseCleanNumber(item.y);
      let price = parseCleanNumber(item.z) || parseCleanNumber(item.pz);
      if (!price && item.b) {
        price = parseCleanNumber(item.b.split("_")[0]);
      }
      if (!price) price = prevClose;
      if (price > 0 && prevClose > 0) {
        map.set(code, {
          date: item.d?.trim() || "",
          price,
          prevClose,
          name: item.n?.trim() || code
        });
      }
    }
  } catch (err) {
    console.warn("[FinanceData] TWSE MIS fetch failed:", err);
  }
  return map;
}

/**
 * Fetch TWSE Official Daily Market Summary (FMTQIK) — Authoritative TAIEX Close, Exact Point Change & Turnover.
 */
async function fetchTwseFmtqik(): Promise<{
  adDate: string;
  compactDate: string;
  price: number;
  change: number;
  changePercent: number;
  turnoverBillion: number;
} | null> {
  try {
    const res = await fetch("https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?response=json", {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      stat?: string;
      data?: string[][];
    };
    const rows = json.data || [];
    if (json.stat !== "OK" || rows.length === 0) return null;

    const latest = rows[rows.length - 1];
    const prev = rows.length >= 2 ? rows[rows.length - 2] : null;

    // Fields: ["日期", "成交股數", "成交金額", "成交筆數", "發行量加權股價指數", "漲跌點數"]
    const adDate = rocSlashToAdSlash(latest[0]);
    const compactDate = adDate.replace(/\//g, "");
    const turnoverTwd = parseCleanNumber(latest[2]);
    const price = parseCleanNumber(latest[4]);
    const change = parseCleanNumber(latest[5]);
    const prevClose = prev ? parseCleanNumber(prev[4]) : price - change;
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

    return {
      adDate,
      compactDate,
      price: Number(price.toFixed(2)),
      change: Number(change.toFixed(2)),
      changePercent: Number(changePercent.toFixed(2)),
      turnoverBillion: Number((turnoverTwd / 1e8).toFixed(2))
    };
  } catch (err) {
    console.warn("[FinanceData] TWSE FMTQIK fetch failed:", err);
    return null;
  }
}

/**
 * Fetch TWSE Official Individual Stock Daily Closing Data (STOCK_DAY).
 */
async function fetchTwseStockDay(stockNo: string, displayName: string): Promise<{ adDate: string; quote: MarketQuote } | null> {
  try {
    const url = `https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY?response=json&stockNo=${encodeURIComponent(stockNo)}`;
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      stat?: string;
      data?: string[][];
    };
    const rows = json.data || [];
    if (json.stat !== "OK" || rows.length === 0) return null;

    const latest = rows[rows.length - 1];
    const prev = rows.length >= 2 ? rows[rows.length - 2] : null;
    // Fields: ["日期","成交股數","成交金額","開盤價","最高價","最低價","收盤價","漲跌價差","成交筆數","註記"]
    const adDate = rocSlashToAdSlash(latest[0]);
    const volumeShares = parseCleanNumber(latest[1]);
    const price = parseCleanNumber(latest[6]);
    const rawDiff = latest[7]?.trim() || "0";
    let change = parseCleanNumber(rawDiff);
    if (rawDiff.toUpperCase().includes("X") && prev && change === 0) {
      change = 0;
    }
    const prevClose = price - change > 0 ? price - change : (prev ? parseCleanNumber(prev[6]) : price);
    const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

    return {
      adDate,
      quote: {
        symbol: stockNo,
        name: displayName,
        price: Number(price.toFixed(2)),
        change: Number(change.toFixed(2)),
        changePercent: Number(changePercent.toFixed(2)),
        volumeLots: Math.round(volumeShares / 1000)
      }
    };
  } catch (err) {
    console.warn(`[FinanceData] TWSE STOCK_DAY (${stockNo}) fetch failed:`, err);
    return null;
  }
}

/**
 * Fetch TWSE Market Breadth (上漲/漲停、下跌/跌停、持平家數) from MI_INDEX?type=MS.
 */
async function fetchTwseMarketBreadth(): Promise<{ dateCompact: string; breadth: MarketBreadth } | null> {
  try {
    const res = await fetch("https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?response=json&type=MS", {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      date?: string;
      tables?: Array<{
        title?: string;
        data?: string[][];
      }>;
    };

    const breadthTable = (json.tables || []).find((t) => t.title?.includes("漲跌證券數合計"));
    if (!breadthTable || !breadthTable.data) return null;

    const parseCountPair = (cell: string | undefined): [number, number] => {
      if (!cell) return [0, 0];
      // Format e.g. "971(57)" -> [971, 57]
      const m = cell.replace(/,/g, "").match(/(\d+)(?:\((\d+)\))?/);
      if (!m) return [0, 0];
      return [Number(m[1] || 0), Number(m[2] || 0)];
    };

    let upCount = 0;
    let limitUpCount = 0;
    let downCount = 0;
    let limitDownCount = 0;
    let unchangedCount = 0;

    for (const row of breadthTable.data) {
      const label = row[0] || "";
      const stockCol = row[2] || ""; // Column 2 is "股票" (regular common stocks)
      if (label.includes("上漲")) {
        [upCount, limitUpCount] = parseCountPair(stockCol);
      } else if (label.includes("下跌")) {
        [downCount, limitDownCount] = parseCountPair(stockCol);
      } else if (label.includes("持平")) {
        [unchangedCount] = parseCountPair(stockCol);
      }
    }

    if (upCount === 0 && downCount === 0) return null;
    return {
      dateCompact: json.date || "",
      breadth: { upCount, limitUpCount, downCount, limitDownCount, unchangedCount }
    };
  } catch (err) {
    console.warn("[FinanceData] TWSE Market Breadth fetch failed:", err);
    return null;
  }
}

/**
 * Fetch TWSE Institutional Investors Cash Buy/Sell Summary (三大法人買賣金額統計表 BFI82U).
 * Official release: ~15:00-15:10 TW time on trading days.
 */
export async function fetchTwseInstitutionalCash(): Promise<{ compactDate: string; flow: InstitutionalCashFlow } | null> {
  try {
    const res = await fetch("https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json", {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      stat?: string;
      date?: string;
      data?: string[][];
    };

    if (json.stat !== "OK" || !json.data || json.data.length === 0) return null;
    const compactDate = (json.date || "").trim();
    const dateSlash = compactToSlash(compactDate);

    let foreignNet = 0;
    let trustNet = 0;
    let dealerSelf = 0;
    let dealerHedge = 0;
    let totalNet = 0;

    for (const row of json.data) {
      const unit = (row[0] || "").trim();
      const diffTwd = parseCleanNumber(row[3]); // ["單位名稱", "買進金額", "賣出金額", "買賣差額"]
      if (unit.startsWith("外資及陸資")) {
        foreignNet = diffTwd;
      } else if (unit === "投信" || unit.startsWith("投信")) {
        trustNet = diffTwd;
      } else if (unit.includes("自行買賣")) {
        dealerSelf = diffTwd;
      } else if (unit.includes("避險")) {
        dealerHedge = diffTwd;
      } else if (unit.includes("合計")) {
        totalNet = diffTwd;
      }
    }

    const toBillion = (v: number) => Number((v / 1e8).toFixed(2));
    const dealerTotal = dealerSelf + dealerHedge;
    if (!totalNet) totalNet = foreignNet + trustNet + dealerTotal;

    return {
      compactDate,
      flow: {
        date: dateSlash,
        foreignNetBillion: toBillion(foreignNet),
        trustNetBillion: toBillion(trustNet),
        dealerSelfBillion: toBillion(dealerSelf),
        dealerHedgeBillion: toBillion(dealerHedge),
        dealerTotalBillion: toBillion(dealerTotal),
        totalNetBillion: toBillion(totalNet)
      }
    };
  } catch (err) {
    console.warn("[FinanceData] TWSE BFI82U fetch failed:", err);
    return null;
  }
}

/**
 * Fetch TAIFEX Institutional TXF Futures Open Interest (期交所三大法人臺股期貨未平倉淨口數與增減).
 * Official release: ~15:05-15:20 TW time on trading days.
 */
export async function fetchTaifexInstitutionalFutures(): Promise<{ slashDate: string; futures: InstitutionalFuturesPosition } | null> {
  try {
    const now = new Date();
    const tenDaysAgo = new Date(now.getTime() - 10 * 86400 * 1000);
    const endParts = getTaiwanDateParts(now);
    const startParts = getTaiwanDateParts(tenDaysAgo);

    const body = new URLSearchParams({
      queryStartDate: startParts.slash,
      queryEndDate: endParts.slash,
      commodityId: "TXF"
    }).toString();

    const res = await fetch("https://www.taifex.com.tw/cht/3/futContractsDateDown", {
      method: "POST",
      headers: {
        ...BROWSER_HEADERS,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body,
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) return null;

    const buffer = await res.arrayBuffer();
    let csvText = "";
    try {
      csvText = new TextDecoder("big5").decode(buffer);
    } catch {
      csvText = new TextDecoder("utf-8").decode(buffer);
    }

    if (csvText.includes("<!DOCTYPE") || csvText.includes("查無資料")) {
      return null;
    }

    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => /^\d{4}\/\d{2}\/\d{2},/.test(l));

    if (lines.length === 0) return null;

    // Group by date -> { foreign, trust, dealer } net open interest (column 13: 多空未平倉口數淨額)
    const byDate = new Map<string, { foreign: number; trust: number; dealer: number }>();
    for (const line of lines) {
      const cols = line.split(",");
      if (cols.length < 14) continue;
      const d = cols[0].trim();
      const role = cols[2].trim();
      const netOi = parseCleanNumber(cols[13]);

      const rec = byDate.get(d) || { foreign: 0, trust: 0, dealer: 0 };
      if (role.includes("外資")) rec.foreign = netOi;
      else if (role.includes("投信")) rec.trust = netOi;
      else if (role.includes("自營商")) rec.dealer = netOi;
      byDate.set(d, rec);
    }

    const sortedDates = Array.from(byDate.keys()).sort();
    if (sortedDates.length === 0) return null;

    const latestDate = sortedDates[sortedDates.length - 1];
    const prevDate = sortedDates.length >= 2 ? sortedDates[sortedDates.length - 2] : null;
    const latestRec = byDate.get(latestDate)!;
    const prevRec = prevDate ? byDate.get(prevDate) : null;

    return {
      slashDate: latestDate,
      futures: {
        date: latestDate,
        foreignNetOi: latestRec.foreign,
        foreignOiChange: prevRec ? latestRec.foreign - prevRec.foreign : 0,
        trustNetOi: latestRec.trust,
        trustOiChange: prevRec ? latestRec.trust - prevRec.trust : 0,
        dealerNetOi: latestRec.dealer,
        dealerOiChange: prevRec ? latestRec.dealer - prevRec.dealer : 0
      }
    };
  } catch (err) {
    console.warn("[FinanceData] TAIFEX TXF fetch failed:", err);
    return null;
  }
}

/**
 * Fetch TWSE Institutional Top Buy/Sell Individual Stocks (T86 三大法人買賣超日報).
 * Official release: ~16:00-16:30 TW time. Only returned if matching target trading date!
 */
async function fetchTwseInstitutionalTopStocks(expectedCompactDate?: string): Promise<{ compactDate: string; top: InstitutionalTopStocks } | null> {
  try {
    const url = "https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999";
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) return null;

    const json = (await res.json()) as {
      stat?: string;
      date?: string;
      data?: string[][];
    };

    if (json.stat !== "OK" || !json.data || json.data.length === 0) return null;
    const compactDate = (json.date || "").trim();
    if (expectedCompactDate && compactDate !== expectedCompactDate) {
      return null;
    }

    // Filter regular 4-digit listed companies (exclude ETFs starting with "00")
    const commonStocks = json.data.filter((r) => {
      const code = (r[0] || "").trim();
      return /^\d{4}$/.test(code) && !code.startsWith("00");
    });

    if (commonStocks.length === 0) return null;

    // Column 4: 外陸資買賣超股數, Column 10: 投信買賣超股數
    const toRankItem = (r: string[], colIdx: number): StockRankItem => ({
      code: (r[0] || "").trim(),
      name: (r[1] || "").trim(),
      netLots: Math.round(parseCleanNumber(r[colIdx]) / 1000)
    });

    const byForeign = [...commonStocks].sort((a, b) => parseCleanNumber(b[4]) - parseCleanNumber(a[4]));
    const byTrust = [...commonStocks].sort((a, b) => parseCleanNumber(b[10]) - parseCleanNumber(a[10]));

    return {
      compactDate,
      top: {
        date: compactToSlash(compactDate),
        foreignBuy: byForeign.slice(0, 3).map((r) => toRankItem(r, 4)).filter((i) => i.netLots > 0),
        foreignSell: byForeign.slice(-3).reverse().map((r) => toRankItem(r, 4)).filter((i) => i.netLots < 0),
        trustBuy: byTrust.slice(0, 3).map((r) => toRankItem(r, 10)).filter((i) => i.netLots > 0),
        trustSell: byTrust.slice(-3).reverse().map((r) => toRankItem(r, 10)).filter((i) => i.netLots < 0)
      }
    };
  } catch (err) {
    console.warn("[FinanceData] TWSE T86 fetch failed:", err);
    return null;
  }
}

/**
 * Fetch comprehensive Taiwan Stock & Institutional Investors Closing Report.
 * Uses 4 lightweight TWSE calls + 1 batched MIS call + 1 TAIFEX call in parallel to avoid TWSE connection throttling.
 */
export async function fetchTaiwanMarketReport(): Promise<TaiwanMarketReport> {
  const todayParts = getTaiwanDateParts();
  const keyStocks = [
    { code: "2330", yf: "2330.TW", name: "台積電" },
    { code: "2317", yf: "2317.TW", name: "鴻海" },
    { code: "2454", yf: "2454.TW", name: "聯發科" },
    { code: "2382", yf: "2382.TW", name: "廣達" },
    { code: "0050", yf: "0050.TW", name: "元大台灣50" }
  ];

  const [fmtqik, misMap, breadthRes, cashRes, futuresRes, topRes] = await Promise.all([
    fetchTwseFmtqik(),
    fetchTwseMisQuotes(["t00", ...keyStocks.map((s) => s.code)]),
    fetchTwseMarketBreadth(),
    fetchTwseInstitutionalCash(),
    fetchTaifexInstitutionalFutures(),
    fetchTwseInstitutionalTopStocks()
  ]);

  let tradingDate = todayParts.slash;
  let tradingCompact = todayParts.compact;
  let isMarketOpenToday = true;
  let isIntraday = false;
  let turnoverBillion = 0;
  let taiexQuote: MarketQuote | null = null;

  const misTaiex = misMap.get("t00");

  if (fmtqik && fmtqik.compactDate === todayParts.compact) {
    tradingDate = fmtqik.adDate;
    tradingCompact = fmtqik.compactDate;
    turnoverBillion = fmtqik.turnoverBillion;
    taiexQuote = {
      symbol: "^TWII",
      name: "加權指數",
      price: fmtqik.price,
      change: fmtqik.change,
      changePercent: fmtqik.changePercent
    };
  } else if (misTaiex && misTaiex.date === todayParts.compact) {
    tradingDate = todayParts.slash;
    tradingCompact = todayParts.compact;
    isIntraday = true;
    const chg = misTaiex.price - misTaiex.prevClose;
    const pct = misTaiex.prevClose > 0 ? (chg / misTaiex.prevClose) * 100 : 0;
    taiexQuote = {
      symbol: "^TWII",
      name: "加權指數",
      price: Number(misTaiex.price.toFixed(2)),
      change: Number(chg.toFixed(2)),
      changePercent: Number(pct.toFixed(2))
    };
  } else if (fmtqik) {
    tradingDate = fmtqik.adDate;
    tradingCompact = fmtqik.compactDate;
    isMarketOpenToday = false;
    turnoverBillion = fmtqik.turnoverBillion;
    taiexQuote = {
      symbol: "^TWII",
      name: "加權指數",
      price: fmtqik.price,
      change: fmtqik.change,
      changePercent: fmtqik.changePercent
    };
  } else {
    const yfTaiex = await fetchStockQuote("^TWII", "加權指數");
    taiexQuote = yfTaiex || {
      symbol: "^TWII",
      name: "加權指數",
      price: 0,
      change: 0,
      changePercent: 0
    };
  }

  // Resolve key stocks & ETF quotes via batched TWSE MIS first, falling back to STOCK_DAY / Yahoo Finance only if needed
  const stockQuotes = (
    await Promise.all(
      keyStocks.map(async (target) => {
        const mis = misMap.get(target.code);
        if (mis && (!tradingCompact || mis.date === tradingCompact)) {
          const chg = mis.price - mis.prevClose;
          const pct = mis.prevClose > 0 ? (chg / mis.prevClose) * 100 : 0;
          return {
            symbol: target.code,
            name: target.name,
            price: Number(mis.price.toFixed(2)),
            change: Number(chg.toFixed(2)),
            changePercent: Number(pct.toFixed(2))
          };
        }
        const sd = await fetchTwseStockDay(target.code, target.name);
        if (sd) return sd.quote;
        return fetchStockQuote(target.yf, target.name);
      })
    )
  ).filter((s): s is MarketQuote => s !== null);

  const institutionalCash =
    cashRes && cashRes.compactDate === tradingCompact ? cashRes.flow : undefined;

  const institutionalFutures =
    futuresRes && futuresRes.slashDate === tradingDate ? futuresRes.futures : undefined;

  const breadth =
    breadthRes && (!breadthRes.dateCompact || breadthRes.dateCompact === tradingCompact)
      ? breadthRes.breadth
      : undefined;

  const topStocks =
    topRes && topRes.compactDate === tradingCompact ? topRes.top : undefined;

  return {
    tradingDate,
    isMarketOpenToday,
    isIntraday,
    taiex: taiexQuote,
    turnoverBillion,
    breadth,
    quotes: [taiexQuote, ...stockQuotes],
    institutionalCash,
    institutionalFutures,
    topStocks
  };
}

/**
 * Fetch major Crypto prices (BTC & ETH) via CoinGecko public API.
 */
export async function fetchCryptoQuotes(): Promise<CryptoQuote[]> {
  try {
    const url = "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum&vs_currencies=usd,twd&include_24hr_change=true";
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6000)
    });

    if (!res.ok) return getFallbackCrypto();

    const data = (await res.json()) as {
      bitcoin?: { usd: number; twd: number; usd_24h_change: number };
      ethereum?: { usd: number; twd: number; usd_24h_change: number };
    };

    const quotes: CryptoQuote[] = [];

    if (data.bitcoin) {
      quotes.push({
        symbol: "BTC",
        name: "比特幣",
        priceUsd: Math.round(data.bitcoin.usd),
        priceTwd: Math.round(data.bitcoin.twd),
        changePercent24h: Number(data.bitcoin.usd_24h_change.toFixed(2))
      });
    }

    if (data.ethereum) {
      quotes.push({
        symbol: "ETH",
        name: "以太坊",
        priceUsd: Math.round(data.ethereum.usd),
        priceTwd: Math.round(data.ethereum.twd),
        changePercent24h: Number(data.ethereum.usd_24h_change.toFixed(2))
      });
    }

    return quotes.length > 0 ? quotes : getFallbackCrypto();
  } catch (err) {
    console.warn("[FinanceData] CoinGecko API failed, using fallback:", err);
    return getFallbackCrypto();
  }
}

function getFallbackCrypto(): CryptoQuote[] {
  return [
    { symbol: "BTC", name: "比特幣", priceUsd: 78500, priceTwd: 2490000, changePercent24h: 0.5 },
    { symbol: "ETH", name: "以太坊", priceUsd: 2420, priceTwd: 76800, changePercent24h: -0.3 }
  ];
}

/**
 * Fetch full morning finance snapshot (US Stocks + Crypto).
 */
export async function fetchMorningFinanceSnapshot(): Promise<{ usStocks: MarketQuote[]; crypto: CryptoQuote[] }> {
  const stockTargets = [
    { sym: "^IXIC", name: "那斯達克" },
    { sym: "^GSPC", name: "標普 500" },
    { sym: "TSM", name: "台積電 ADR" },
    { sym: "NVDA", name: "輝達 (NVDA)" }
  ];

  const stockPromises = stockTargets.map((t) => fetchStockQuote(t.sym, t.name));
  const [cryptoQuotes, ...stockResults] = await Promise.all([
    fetchCryptoQuotes(),
    ...stockPromises
  ]);

  const validStocks = stockResults.filter((s): s is MarketQuote => s !== null);

  return {
    usStocks: validStocks,
    crypto: cryptoQuotes
  };
}

/**
 * Fetch Taiwan Stock closing snapshot (authoritative TWSE quotes).
 */
export async function fetchTaiwanStockSnapshot(): Promise<MarketQuote[]> {
  const report = await fetchTaiwanMarketReport();
  return report.quotes;
}
