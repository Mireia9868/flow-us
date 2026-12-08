/**
 * PricePilot 定价引擎（纯函数，不依赖 Shopify / Prisma）
 * 所有价格单位为该店铺币种的主单位（如 USD 12.34）。
 */

export type Strategy = "INVENTORY" | "MARGIN" | "COMPETITOR";
export type Action =
  | "ADJUST_PRICE"
  | "SET_PRICE"
  | "ACHIEVE_MARGIN"
  | "MATCH_COMPETITOR"
  | "SET_DISCOUNT";
export type Rounding = "NONE" | "PSYCHOLOGICAL_99" | "PSYCHOLOGICAL_95" | "WHOLE";
export type CompareAtMode = "KEEP" | "BEFORE_PRICE" | "NONE";
export type ResolutionMode = "FIRST_MATCH" | "LOWEST" | "HIGHEST";

export interface VariantInput {
  variantId: string;
  productId: string;
  title: string;
  sku?: string | null;
  currentPrice: number;
  compareAtPrice?: number | null;
  cost?: number | null;
  inventory: number;
  competitorPrice?: number | null;
  tags?: string[];
  collectionIds?: string[];
}

export interface RuleConditions {
  inventoryMax?: number | null;
  inventoryMin?: number | null;
  marginMax?: number | null; // 当前毛利率 <= 阈值（0-1）
  marginMin?: number | null; // 当前毛利率 >= 阈值（0-1）
  competitorGapPct?: number | null; // 与竞品价差绝对值百分比阈值
  skus?: string[];
  tags?: string[];
  collections?: string[];
}

export interface RuleSettings {
  action: Action;
  value?: number | null; // ADJUST_PRICE 百分比 / SET_PRICE 目标价 / ACHIEVE_MARGIN 目标毛利率(0-1) / SET_DISCOUNT 折扣百分比
  matchOffsetPct?: number | null; // MATCH_COMPETITOR 相对竞品价偏移，如 -3
  floorMarginPct?: number | null; // 硬底线毛利率（百分数，如 8）
  floorPrice?: number | null;
  ceilingPrice?: number | null;
  rounding?: Rounding;
  compareAtMode?: CompareAtMode;
  discountPctOverride?: number | null;
}

export interface PricingRule {
  id: string;
  name: string;
  strategy: Strategy;
  enabled: boolean;
  priority: number;
  conditions: RuleConditions;
  settings: RuleSettings;
}

export interface Guardrails {
  paymentFeePct: number; // 支付手续费百分比，如 2.9
  fixedFeePerOrder: number; // 每单固定费用，如 0.3
  maxChangePct: number; // 单次调价最大幅度（百分数），如 50
  resolutionMode: ResolutionMode;
  minAbsPrice?: number;
}

export interface PriceDecision {
  variantId: string;
  productId: string;
  title: string;
  sku: string | null;
  beforePrice: number;
  afterPrice: number;
  beforeCompareAt: number | null;
  afterCompareAt: number | null;
  cost: number | null;
  inventory: number;
  competitorPrice: number | null;
  marginBefore: number | null; // 0-1
  marginAfter: number | null; // 0-1
  matchedRules: string[];
  reason: string;
  warnings: string[];
  changed: boolean;
}

export interface DecisionSummary {
  total: number;
  changed: number;
  priceDown: number;
  priceUp: number;
  avgMarginBefore: number | null;
  avgMarginAfter: number | null;
  warnings: number;
  totalMonthlyDelta: number; // 假设销量不变的月销售额变化（示意，按当前价差计）
}

export const DEFAULT_GUARDRAILS: Guardrails = {
  paymentFeePct: 2.9,
  fixedFeePerOrder: 0.3,
  maxChangePct: 50,
  resolutionMode: "FIRST_MATCH",
  minAbsPrice: 0.5,
};

/** 净毛利额 = 售价 - 支付手续费 - 固定费用 - 成本 */
export function grossProfit(
  price: number,
  cost: number | null | undefined,
  g: Guardrails,
): number | null {
  if (cost == null || !Number.isFinite(cost)) return null;
  return price * (1 - g.paymentFeePct / 100) - g.fixedFeePerOrder - cost;
}

/** 毛利率 = 净毛利额 / 售价 */
export function marginRate(
  price: number,
  cost: number | null | undefined,
  g: Guardrails,
): number | null {
  if (!price || price <= 0) return null;
  const profit = grossProfit(price, cost, g);
  return profit == null ? null : profit / price;
}

/** 达到目标毛利率所需的最低售价 */
export function priceForMargin(
  targetMargin: number,
  cost: number,
  g: Guardrails,
): number {
  const denominator = 1 - g.paymentFeePct / 100 - targetMargin;
  if (denominator <= 0.01) return Number.POSITIVE_INFINITY;
  return (cost + g.fixedFeePerOrder) / denominator;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function applyRounding(price: number, rounding: Rounding): number {
  switch (rounding) {
    case "PSYCHOLOGICAL_99":
      return round(Math.floor(price) + 0.99);
    case "PSYCHOLOGICAL_95":
      return round(Math.floor(price) + 0.95);
    case "WHOLE":
      return Math.round(price);
    case "NONE":
    default:
      return round(price);
  }
}

function listIncludes(haystack: string[] | undefined, needle: string | null | undefined): boolean {
  if (!haystack || haystack.length === 0) return true; // 未配置 = 不限定
  if (!needle) return false;
  return haystack.includes(needle);
}

/** 判断变体是否满足规则的筛选条件 */
export function matchesConditions(v: VariantInput, c: RuleConditions, g: Guardrails): boolean {
  if (!listIncludes(c.skus, v.sku)) return false;
  if (!listIncludes(c.tags, v.tags?.join(","))) {
    const anyTag = (v.tags ?? []).some((tag) => c.tags?.includes(tag));
    if (!anyTag) return false;
  }
  if (!listIncludes(c.collections, v.collectionIds?.join(","))) {
    const anyCollection = (v.collectionIds ?? []).some((id) => c.collections?.includes(id));
    if (!anyCollection) return false;
  }
  if (c.inventoryMax != null && v.inventory > c.inventoryMax) return false;
  if (c.inventoryMin != null && v.inventory < c.inventoryMin) return false;

  const currentMargin = marginRate(v.currentPrice, v.cost, g);
  if (c.marginMax != null) {
    if (currentMargin == null || currentMargin > c.marginMax) return false;
  }
  if (c.marginMin != null) {
    if (currentMargin == null || currentMargin < c.marginMin) return false;
  }
  if (c.competitorGapPct != null) {
    if (v.competitorPrice == null || v.currentPrice <= 0) return false;
    const gap = Math.abs(v.competitorPrice - v.currentPrice) / v.currentPrice * 100;
    if (gap < c.competitorGapPct) return false;
  }
  return true;
}

interface Candidate {
  rule: PricingRule;
  price: number;
}

function candidatePrice(v: VariantInput, rule: PricingRule, g: Guardrails): number | null {
  const s = rule.settings;
  switch (s.action) {
    case "ADJUST_PRICE":
      return v.currentPrice * (1 + (s.value ?? 0) / 100);
    case "SET_PRICE":
      return s.value ?? null;
    case "ACHIEVE_MARGIN": {
      if (v.cost == null) return null;
      return priceForMargin(s.value ?? 0.25, v.cost, g);
    }
    case "MATCH_COMPETITOR": {
      if (v.competitorPrice == null) return null;
      return v.competitorPrice * (1 + (s.matchOffsetPct ?? 0) / 100);
    }
    case "SET_DISCOUNT":
      return v.currentPrice * (1 - (s.discountPctOverride ?? s.value ?? 10) / 100);
    default:
      return null;
  }
}

/** 计算单个变体的目标价与护栏结果 */
export function evaluateVariant(
  v: VariantInput,
  rules: PricingRule[],
  g: Guardrails = DEFAULT_GUARDRAILS,
): PriceDecision {
  const warnings: string[] = [];
  const marginBefore = marginRate(v.currentPrice, v.cost, g);

  if (v.cost == null) {
    warnings.push("缺少成本，无法计算毛利与毛利底线");
  }

  const activeRules = rules
    .filter((r) => r.enabled)
    .sort((a, b) => a.priority - b.priority);

  const candidates: Candidate[] = [];
  for (const rule of activeRules) {
    if (!matchesConditions(v, rule.conditions, g)) continue;
    const price = candidatePrice(v, rule, g);
    if (price == null || !Number.isFinite(price)) {
      warnings.push(`规则「${rule.name}」无法计算目标价（缺少成本或竞品价）`);
      continue;
    }
    candidates.push({ rule, price });
  }

  let selected: Candidate | undefined;
  if (candidates.length > 0) {
    if (g.resolutionMode === "LOWEST") {
      selected = candidates.reduce((a, b) => (b.price < a.price ? b : a));
    } else if (g.resolutionMode === "HIGHEST") {
      selected = candidates.reduce((a, b) => (b.price > a.price ? b : a));
    } else {
      selected = candidates[0];
    }
  }

  let afterPrice = selected ? selected.price : v.currentPrice;
  let afterCompareAt = v.compareAtPrice ?? null;
  const matchedRules = selected ? [selected.rule.id] : candidates.map((c) => c.rule.id);
  const reason = selected
    ? `${selected.rule.name}（${selected.rule.strategy}）`
    : "未命中任何规则，保持原价";

  if (selected) {
    const s = selected.rule.settings;

    // 1) 毛利底线
    if (s.floorMarginPct != null && v.cost != null) {
      const floor = priceForMargin(s.floorMarginPct / 100, v.cost, g);
      if (Number.isFinite(floor) && afterPrice < floor) {
        afterPrice = floor;
        warnings.push(`已按最低毛利率 ${s.floorMarginPct}% 抬价至 ${round(floor)}`);
      }
    }
    if (s.floorPrice != null && afterPrice < s.floorPrice) {
      afterPrice = s.floorPrice;
      warnings.push(`已按最低价 ${s.floorPrice} 抬价`);
    }

    // 2) 单次调价幅度限制
    if (v.currentPrice > 0) {
      const maxDelta = v.currentPrice * (g.maxChangePct / 100);
      const lower = Math.max(g.minAbsPrice ?? 0, v.currentPrice - maxDelta);
      const upper = v.currentPrice + maxDelta;
      if (afterPrice < lower || afterPrice > upper) {
        afterPrice = Math.min(upper, Math.max(lower, afterPrice));
        warnings.push(`调价幅度超过 ±${g.maxChangePct}%，已截断`);
      }
    }

    // 3) 价格上限
    if (s.ceilingPrice != null && afterPrice > s.ceilingPrice) {
      afterPrice = s.ceilingPrice;
      warnings.push(`已按最高价 ${s.ceilingPrice} 压回`);
    }

    // 4) 尾数策略
    if (s.rounding && s.rounding !== "NONE") {
      afterPrice = applyRounding(afterPrice, s.rounding);
    }

    // 5) rounding 后再次钳制到硬底线
    if (s.floorPrice != null && afterPrice < s.floorPrice) afterPrice = s.floorPrice;
    if (v.cost != null && s.floorMarginPct != null) {
      const floor = priceForMargin(s.floorMarginPct / 100, v.cost, g);
      if (Number.isFinite(floor) && afterPrice < floor) {
        afterPrice = applyRounding(Math.ceil(floor * 100) / 100, s.rounding ?? "NONE");
      }
    }

    // 6) compare-at 展示价
    if (s.compareAtMode === "NONE") {
      afterCompareAt = null;
    } else if (s.compareAtMode === "BEFORE_PRICE" && afterPrice < v.currentPrice) {
      afterCompareAt = v.currentPrice;
    }
  }

  afterPrice = round(Math.max(0, afterPrice));
  if (afterCompareAt != null && afterCompareAt <= afterPrice) afterCompareAt = null;

  return {
    variantId: v.variantId,
    productId: v.productId,
    title: v.title,
    sku: v.sku ?? null,
    beforePrice: v.currentPrice,
    afterPrice,
    beforeCompareAt: v.compareAtPrice ?? null,
    afterCompareAt,
    cost: v.cost ?? null,
    inventory: v.inventory,
    competitorPrice: v.competitorPrice ?? null,
    marginBefore,
    marginAfter: marginRate(afterPrice, v.cost, g),
    matchedRules,
    reason,
    warnings,
    changed: Math.abs(afterPrice - v.currentPrice) > 0.001 ||
      afterCompareAt !== (v.compareAtPrice ?? null),
  };
}

export function evaluateAll(
  variants: VariantInput[],
  rules: PricingRule[],
  g: Guardrails = DEFAULT_GUARDRAILS,
): PriceDecision[] {
  return variants.map((v) => evaluateVariant(v, rules, g));
}

export function summarize(decisions: PriceDecision[]): DecisionSummary {
  const changed = decisions.filter((d) => d.changed);
  const withMarginBefore = decisions.map((d) => d.marginBefore).filter((m): m is number => m != null);
  const withMarginAfter = decisions.map((d) => d.marginAfter).filter((m): m is number => m != null);
  return {
    total: decisions.length,
    changed: changed.length,
    priceDown: changed.filter((d) => d.afterPrice < d.beforePrice).length,
    priceUp: changed.filter((d) => d.afterPrice > d.beforePrice).length,
    avgMarginBefore: withMarginBefore.length
      ? round(withMarginBefore.reduce((a, b) => a + b, 0) / withMarginBefore.length * 100, 1)
      : null,
    avgMarginAfter: withMarginAfter.length
      ? round(withMarginAfter.reduce((a, b) => a + b, 0) / withMarginAfter.length * 100, 1)
      : null,
    warnings: decisions.reduce((sum, d) => sum + d.warnings.length, 0),
    totalMonthlyDelta: round(changed.reduce((sum, d) => sum + (d.afterPrice - d.beforePrice), 0)),
  };
}

export function defaultRules(): PricingRule[] {
  return [
    {
      id: "rule-inventory-clearance",
      name: "库存清仓（库存 ≤ 50）",
      strategy: "INVENTORY",
      enabled: true,
      priority: 10,
      conditions: { inventoryMax: 50 },
      settings: {
        action: "ADJUST_PRICE",
        value: -20,
        floorMarginPct: 8,
        rounding: "PSYCHOLOGICAL_99",
        compareAtMode: "BEFORE_PRICE",
      },
    },
    {
      id: "rule-margin-floor",
      name: "毛利保护（毛利率 < 20%）",
      strategy: "MARGIN",
      enabled: true,
      priority: 20,
      conditions: { marginMax: 0.2 },
      settings: {
        action: "ACHIEVE_MARGIN",
        value: 0.28,
        floorMarginPct: 25,
        rounding: "PSYCHOLOGICAL_99",
        compareAtMode: "KEEP",
      },
    },
    {
      id: "rule-competitor-follow",
      name: "竞品跟随（低竞品 3%）",
      strategy: "COMPETITOR",
      enabled: true,
      priority: 30,
      conditions: { competitorGapPct: 5 },
      settings: {
        action: "MATCH_COMPETITOR",
        matchOffsetPct: -3,
        floorMarginPct: 12,
        rounding: "PSYCHOLOGICAL_99",
        compareAtMode: "KEEP",
      },
    },
  ];
}
