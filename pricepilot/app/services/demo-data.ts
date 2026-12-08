import type { VariantInput } from "./pricing-engine";

export interface CompetitorRow {
  sku: string;
  price: number;
  currency: string;
  url?: string;
  source: string;
}

const V = (
  id: number,
  productId: number,
  title: string,
  sku: string,
  currentPrice: number,
  cost: number | null,
  inventory: number,
  competitorPrice: number | null,
  compareAtPrice: number | null = null,
  tags: string[] = [],
): VariantInput => ({
  variantId: `gid://shopify/ProductVariant/${id}`,
  productId: `gid://shopify/Product/${productId}`,
  title,
  sku,
  currentPrice,
  cost,
  inventory,
  competitorPrice,
  compareAtPrice,
  tags,
  collectionIds: tags.includes("audio") ? ["gid://shopify/Collection/9001"] : [],
});

export const DEMO_VARIANTS: VariantInput[] = [
  V(1001, 2001, "Aurora 蓝牙耳机 · 黑色", "AUR-BLK", 79.99, 32, 18, 74.99, 99.99, ["audio", "featured"]),
  V(1002, 2001, "Aurora 蓝牙耳机 · 白色", "AUR-WHT", 79.99, 32, 340, 74.99, 99.99, ["audio"]),
  V(1003, 2002, "Echo Mini 音箱 · 灰", "ECH-MINI", 39.99, 34, 62, null, null, ["audio"]),
  V(1004, 2003, "Trail 户外背包 28L", "TRL-28", 129.0, 90, 812, null, 149.0, ["outdoor"]),
  V(1005, 2004, "基础款数据线 1m", "CAB-1M", 12.99, null, 45, 9.99, null, ["accessory"]),
  V(1006, 2005, "Studio 桌面支架", "STD-STAND", 59.0, 20, 120, null, null, ["desk"]),
  V(1007, 2006, "Pro 降噪耳机 · 银", "PRO-SLV", 249.0, 150, 9, 99.0, 289.0, ["audio", "premium"]),
  V(1008, 2007, "旅行收纳袋套装", "TRV-POUCH", 34.5, 14, 0, 29.9, 39.9, ["travel"]),
  V(1009, 2008, "快充充电器 65W", "CHG-65W", 45.0, 21, 260, 44.0, null, ["accessory"]),
  V(1010, 2009, "无线鼠标 · 黑", "MOUSE-BLK", 29.99, 11, 34, 27.99, 35.99, ["desk"]),
  V(1011, 2010, "机械键盘 87 键", "KB-87", 89.99, 55, 190, 85.0, null, ["desk", "featured"]),
  V(1012, 2011, "便携保温杯 500ml", "BOTTLE-500", 26.0, 9, 720, 24.5, 32.0, ["outdoor"]),
];

export const DEMO_COMPETITORS: CompetitorRow[] = DEMO_VARIANTS
  .filter((v) => v.competitorPrice != null)
  .map((v) => ({
    sku: v.sku!,
    price: v.competitorPrice!,
    currency: "USD",
    url: `https://example.com/products/${v.sku!.toLowerCase()}`,
    source: "CSV",
  }));

/** 用竞品价格表覆盖商品变体上的竞品价 */
export function mergeCompetitorPrices(
  variants: VariantInput[],
  rows: CompetitorRow[],
): VariantInput[] {
  const bySku = new Map(rows.map((r) => [r.sku.trim().toUpperCase(), r.price]));
  return variants.map((v) => {
    const price = v.sku ? bySku.get(v.sku.trim().toUpperCase()) : undefined;
    return { ...v, competitorPrice: price ?? v.competitorPrice ?? null };
  });
}
