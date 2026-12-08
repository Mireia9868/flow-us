import type { CompetitorRow } from "./demo-data";

export interface CsvResult {
  rows: CompetitorRow[];
  errors: string[];
}

function splitLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  out.push(current.trim());
  return out;
}

/** 支持 sku,price[,currency][,url][,source]；无表头时按前两列解析 */
export function parseCompetitorCsv(text: string): CsvResult {
  const errors: string[] = [];
  const rows: CompetitorRow[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));

  if (lines.length === 0) return { rows, errors: ["CSV 内容为空"] };

  const header = splitLine(lines[0]).map((h) => h.toLowerCase());
  const hasHeader = header.includes("sku") && header.includes("price");
  const index = (name: string, fallback: number) =>
    hasHeader ? Math.max(0, header.indexOf(name)) : fallback;

  const dataLines = hasHeader ? lines.slice(1) : lines;
  dataLines.forEach((line, i) => {
    const cells = splitLine(line);
    const sku = (cells[index("sku", 0)] ?? "").trim().toUpperCase();
    const priceRaw = (cells[index("price", 1)] ?? "").trim();
    const price = Number(priceRaw.replace(/[$¥€£,\s]/g, ""));
    if (!sku) {
      errors.push(`第 ${i + 2} 行：SKU 为空`);
      return;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push(`第 ${i + 2} 行：价格无效 (${priceRaw})`);
      return;
    }
    rows.push({
      sku,
      price,
      currency: (cells[index("currency", 2)] || "USD").trim().toUpperCase(),
      url: cells[index("url", 3)] || undefined,
      source: cells[index("source", 4)] || "CSV",
    });
  });

  // 同一 SKU 保留最后一条
  const deduped = new Map<string, CompetitorRow>();
  rows.forEach((r) => deduped.set(r.sku, r));
  return { rows: [...deduped.values()], errors };
}

export function toCsv(rows: CompetitorRow[]): string {
  const escape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [
    "sku,price,currency,url,source",
    ...rows.map((r) =>
      [r.sku, String(r.price), r.currency, r.url ?? "", r.source]
        .map(escape)
        .join(","),
    ),
  ].join("\n");
}
