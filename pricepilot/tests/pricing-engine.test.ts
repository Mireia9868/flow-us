import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GUARDRAILS,
  evaluateAll,
  evaluateVariant,
  marginRate,
  priceForMargin,
  summarize,
  type Guardrails,
  type PricingRule,
  type VariantInput,
} from "../app/services/pricing-engine";

const g: Guardrails = { ...DEFAULT_GUARDRAILS };

const variant = (overrides: Partial<VariantInput> = {}): VariantInput => ({
  variantId: "gid://shopify/ProductVariant/1",
  productId: "gid://shopify/Product/1",
  title: "Test product",
  sku: "TEST-1",
  currentPrice: 79.99,
  cost: 32,
  inventory: 100,
  competitorPrice: null,
  ...overrides,
});

const rule = (overrides: Partial<PricingRule> = {}): PricingRule => ({
  id: "r1",
  name: "测试规则",
  strategy: "INVENTORY",
  enabled: true,
  priority: 10,
  conditions: {},
  settings: { action: "ADJUST_PRICE", value: -20 },
  ...overrides,
});

test("库存清仓：库存达标时降价、设置划线价、应用 .99 尾数", () => {
  const v = variant({ inventory: 18, compareAtPrice: 99.99 });
  const r = rule({
    conditions: { inventoryMax: 50 },
    settings: {
      action: "ADJUST_PRICE",
      value: -20,
      floorMarginPct: 8,
      rounding: "PSYCHOLOGICAL_99",
      compareAtMode: "BEFORE_PRICE",
    },
  });
  const d = evaluateVariant(v, [r], g);
  assert.equal(d.afterPrice, 63.99);
  assert.equal(d.afterCompareAt, 79.99);
  assert.equal(d.changed, true);
  assert.ok((d.marginAfter ?? 0) > 0.08);
});

test("库存规则未命中时保持原价", () => {
  const d = evaluateVariant(variant({ inventory: 500 }), [rule({ conditions: { inventoryMax: 50 } })], g);
  assert.equal(d.afterPrice, 79.99);
  assert.equal(d.changed, false);
});

test("毛利保护：目标毛利率可反推最低售价", () => {
  const v = variant({ currentPrice: 39.99, cost: 34, inventory: 300 });
  const r = rule({
    strategy: "MARGIN",
    conditions: { marginMax: 0.2 },
    settings: { action: "ACHIEVE_MARGIN", value: 0.28, floorMarginPct: 25, rounding: "PSYCHOLOGICAL_99" },
  });
  const d = evaluateVariant(v, [r], g);
  assert.equal(d.afterPrice, 49.99);
  assert.ok((d.marginAfter ?? 0) >= 0.28);
  assert.ok(d.marginBefore! < 0.2);
});

test("priceForMargin 公式与 marginRate 自洽", () => {
  const price = priceForMargin(0.3, 50, g);
  assert.ok(Math.abs((marginRate(price, 50, g) ?? 0) - 0.3) < 0.0001);
});

test("竞品跟随：缺竞品价时不命中", () => {
  const r = rule({
    strategy: "COMPETITOR",
    conditions: { competitorGapPct: 5 },
    settings: { action: "MATCH_COMPETITOR", matchOffsetPct: -3 },
  });
  const noCompetitor = evaluateVariant(variant({ currentPrice: 100 }), [r], g);
  assert.equal(noCompetitor.afterPrice, 100);

  const withCompetitor = evaluateVariant(
    variant({ currentPrice: 100, competitorPrice: 90, inventory: 500 }),
    [r],
    g,
  );
  assert.equal(withCompetitor.afterPrice, 87.3);
});

test("毛利底线会截断激进的竞品降价，并给出警告", () => {
  const v = variant({ currentPrice: 199, cost: 150, competitorPrice: 99, inventory: 500 });
  const r = rule({
    strategy: "COMPETITOR",
    conditions: { competitorGapPct: 5 },
    settings: {
      action: "MATCH_COMPETITOR",
      matchOffsetPct: -3,
      floorMarginPct: 12,
      rounding: "PSYCHOLOGICAL_99",
    },
  });
  const d = evaluateVariant(v, [r], g);
  assert.ok(d.afterPrice >= 176);
  assert.ok(d.warnings.some((w) => w.includes("最低毛利率")));
});

test("单次调价幅度上限生效", () => {
  const v = variant({ currentPrice: 100, cost: 20 });
  const r = rule({ settings: { action: "SET_PRICE", value: 200, rounding: "NONE" } });
  const d = evaluateVariant(v, [r], { ...g, maxChangePct: 50 });
  assert.equal(d.afterPrice, 150);
  assert.ok(d.warnings.some((w) => w.includes("截断")));
});

test("多规则冲突：LOWEST 模式取最低目标价", () => {
  const v = variant({ currentPrice: 100, cost: 20 });
  const rules = [
    rule({ id: "a", name: "A", priority: 1, settings: { action: "SET_PRICE", value: 90, rounding: "NONE" } }),
    rule({ id: "b", name: "B", priority: 2, settings: { action: "SET_PRICE", value: 80, rounding: "NONE" } }),
  ];
  const first = evaluateVariant(v, rules, g);
  assert.equal(first.afterPrice, 90);
  const lowest = evaluateVariant(v, rules, { ...g, resolutionMode: "LOWEST" });
  assert.equal(lowest.afterPrice, 80);
});

test("促销折扣：compare-at 设置为原价", () => {
  const v = variant({ currentPrice: 100, cost: 40 });
  const r = rule({
    settings: { action: "SET_DISCOUNT", value: 20, compareAtMode: "BEFORE_PRICE", rounding: "NONE" },
  });
  const d = evaluateVariant(v, [r], g);
  assert.equal(d.afterPrice, 80);
  assert.equal(d.afterCompareAt, 100);
});

test("汇总统计正确", () => {
  const variants = [
    variant({ variantId: "v1", currentPrice: 100, cost: 50, inventory: 10, competitorPrice: 95 }),
    variant({ variantId: "v2", currentPrice: 60, cost: 55, inventory: 200, competitorPrice: null }),
    variant({ variantId: "v3", currentPrice: 30, cost: 10, inventory: 300, competitorPrice: null }),
  ];
  const rules = [
    rule({
      conditions: { inventoryMax: 50 },
      settings: { action: "ADJUST_PRICE", value: -10, rounding: "NONE" },
    }),
    rule({
      strategy: "MARGIN",
      conditions: { marginMax: 0.2 },
      settings: { action: "ACHIEVE_MARGIN", value: 0.3, rounding: "NONE" },
    }),
  ];
  const s = summarize(evaluateAll(variants, rules, g));
  assert.equal(s.total, 3);
  assert.equal(s.changed, 2);
  assert.ok(s.avgMarginAfter! > s.avgMarginBefore!);
});
