import { shopifyApp } from "@shopify/shopify-app-remix/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import { PrismaClient } from "@prisma/client";
import { DEMO_SHOP_ID, isDemoMode } from "./repository.server";
import type { CompetitorRow } from "./demo-data";
import type { PriceDecision, VariantInput } from "./pricing-engine";

const SCOPES = (
  process.env.SCOPES ?? "read_products,write_products,read_inventory"
).split(",");

const globalRef = globalThis as typeof globalThis & { __pricepilotPrisma?: PrismaClient };
function getPrisma(): PrismaClient {
  if (!globalRef.__pricepilotPrisma) globalRef.__pricepilotPrisma = new PrismaClient();
  return globalRef.__pricepilotPrisma;
}

let liveAuth: ReturnType<typeof shopifyApp> | null = null;

function getAuth() {
  if (!liveAuth) {
    if (!process.env.SHOPIFY_API_KEY || !process.env.SHOPIFY_API_SECRET) {
      throw new Error("缺少 SHOPIFY_API_KEY / SHOPIFY_API_SECRET，请设置 DEMO_MODE=1 或填写凭证");
    }
    liveAuth = shopifyApp({
      apiKey: process.env.SHOPIFY_API_KEY,
      apiSecretKey: process.env.SHOPIFY_API_SECRET,
      scopes: SCOPES,
      appUrl: process.env.SHOPIFY_APP_URL ?? "http://localhost:3000",
      sessionStorage: new PrismaSessionStorage(getPrisma()),
    });
  }
  return liveAuth;
}

/** 供 webhook 路由使用：校验 HMAC 并返回 { topic, shop, session } */
export const authenticate = {
  webhook: async (request: Request) => getAuth().authenticate.webhook(request),
};

/** Demo 模式返回 null；真实模式返回已认证的 session */
export async function authenticateAdmin(request: Request) {
  if (isDemoMode()) return { admin: null, session: { shop: DEMO_SHOP_ID } };
  const result = await getAuth().authenticate.admin(request);
  return { admin: result.admin as AdminClient, session: result.session };
}

type AdminClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<{ json: () => Promise<any> }>;
};

export function getShopFromEnv(): string {
  return process.env.SHOPIFY_API_KEY ?? DEMO_SHOP_ID;
}

export async function resolveShopId(request: Request): Promise<string> {
  const { session } = await authenticateAdmin(request);
  return session.shop ?? DEMO_SHOP_ID;
}

export async function handleAuthRequest(request: Request) {
  await getAuth().authenticate.admin(request);
  return null;
}

const CATALOG_QUERY = `
  query PricePilotCatalog($first: Int!, $after: String) {
    products(first: $first, after: $after, query: "status:ACTIVE") {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        title
        tags
        variants(first: 100) {
          nodes {
            id
            title
            sku
            price
            compareAtPrice
            inventoryQuantity
            inventoryItem { unitCost { amount } }
            metafield(namespace: "pricepilot", key: "competitor_price") { value }
          }
        }
      }
    }
  }
`;

const BULK_UPDATE = `
  mutation PricePilotBulkUpdate($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants, allowPartialUpdates: true) {
      productVariants { id price compareAtPrice }
      userErrors { field message }
    }
  }
`;

/** 从 Shopify 拉取在售商品变体，并合并 CSV 竞品价 / metafield 竞品价 */
export async function fetchCatalogVariants(
  admin: AdminClient,
  competitorRows: CompetitorRow[],
): Promise<VariantInput[]> {
  const bySku = new Map(competitorRows.map((r) => [r.sku.trim().toUpperCase(), r.price]));
  const result: VariantInput[] = [];
  let after: string | null = null;

  do {
    const response = await admin.graphql(CATALOG_QUERY, {
      variables: { first: 100, after },
    });
    const body = await response.json();
    if (body.errors?.length) {
      throw new Error(`Shopify 查询失败：${body.errors.map((e: any) => e.message).join("; ")}`);
    }
    const connection = body.data?.products;
    if (!connection) break;

    for (const product of connection.nodes) {
      for (const v of product.variants?.nodes ?? []) {
        const sku = v.sku?.trim().toUpperCase() ?? null;
        const metaPrice = v.metafield?.value ? Number(v.metafield.value) : null;
        result.push({
          variantId: v.id,
          productId: product.id,
          title: `${product.title} · ${v.title}`,
          sku,
          currentPrice: Number(v.price),
          compareAtPrice: v.compareAtPrice ? Number(v.compareAtPrice) : null,
          cost: v.inventoryItem?.unitCost?.amount != null
            ? Number(v.inventoryItem.unitCost.amount)
            : null,
          inventory: Number(v.inventoryQuantity ?? 0),
          competitorPrice: sku ? (bySku.get(sku) ?? metaPrice ?? null) : metaPrice,
          tags: product.tags ?? [],
        });
      }
    }
    after = connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null;
  } while (after);

  return result;
}

export interface ApplyResult {
  applied: number;
  failed: Array<{ variantId: string; message: string }>;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const MAX_RETRIES = 5;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 从 GraphQL 响应中识别限流，并给出建议等待毫秒数 */
function throttleInfo(body: any): { throttled: boolean; waitMs: number } {
  const errors = body?.errors ?? [];
  const throttled = errors.some((e: any) => e?.extensions?.code === "THROTTLED");
  const status = body?.extensions?.cost?.throttleStatus;
  if (!throttled) return { throttled: false, waitMs: 0 };

  // 按可用容量与恢复速率估算；最多等 5 秒，避免长阻塞
  const deficit = status ? Math.max(0, status.maximumAvailable - status.currentlyAvailable) : 100;
  const restoreRate = status?.restoreRate ?? 50;
  const waitMs = Math.min(5000, Math.max(250, Math.ceil((deficit / restoreRate) * 1000)));
  return { throttled: true, waitMs };
}

/** 按商品分组调用 productVariantsBulkUpdate 写回价格，遇限流自动退避重试 */
export async function applyDecisions(
  admin: AdminClient,
  decisions: PriceDecision[],
  direction: "forward" | "reverse" = "forward",
): Promise<ApplyResult> {
  const targets = decisions.filter((d) => d.changed && d.afterPrice > 0);
  const grouped = new Map<string, PriceDecision[]>();
  for (const d of targets) {
    const list = grouped.get(d.productId) ?? [];
    list.push(d);
    grouped.set(d.productId, list);
  }

  let applied = 0;
  const failed: ApplyResult["failed"] = [];

  for (const [productId, items] of grouped) {
    for (const batch of chunks(items, 50)) {
      const variants = batch.map((d) => {
        const price = direction === "forward" ? d.afterPrice : d.beforePrice;
        const compareAt = direction === "forward" ? d.afterCompareAt : d.beforeCompareAt;
        return {
          id: d.variantId,
          price: price.toFixed(2),
          compareAtPrice: compareAt != null && compareAt > 0 ? compareAt.toFixed(2) : null,
        };
      });

      let succeeded = false;
      for (let attempt = 0; attempt <= MAX_RETRIES && !succeeded; attempt++) {
        try {
          const response = await admin.graphql(BULK_UPDATE, {
            variables: { productId, variants },
          });
          const body = await response.json();
          const info = throttleInfo(body);

          if (info.throttled && attempt < MAX_RETRIES) {
            await sleep(info.waitMs);
            continue;
          }

          const userErrors = body.data?.productVariantsBulkUpdate?.userErrors ?? [];
          const topErrors = (body.errors ?? []).filter(
            (e: any) => e?.extensions?.code !== "THROTTLED",
          );
          if (topErrors.length || userErrors.length) {
            for (const err of [...topErrors, ...userErrors]) {
              failed.push({
                variantId: String(err.field?.join?.(".") ?? productId),
                message: err.message ?? String(err),
              });
            }
          } else {
            applied += batch.length;
            succeeded = true;
          }
        } catch (error) {
          // 网络/5xx 也做有限次退避，避免瞬时故障导致整批失败
          if (attempt < MAX_RETRIES) {
            await sleep(300 * (attempt + 1));
            continue;
          }
          failed.push({
            variantId: productId,
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }
  return { applied, failed };
}
