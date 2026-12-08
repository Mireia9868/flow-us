import { PrismaClient } from "@prisma/client";
import type {
  Guardrails,
  PriceDecision,
  PricingRule,
  DecisionSummary,
} from "./pricing-engine";
import { DEFAULT_GUARDRAILS, defaultRules } from "./pricing-engine";
import {
  DEMO_COMPETITORS,
  DEMO_VARIANTS,
  mergeCompetitorPrices,
  type CompetitorRow,
} from "./demo-data";
import type { VariantInput } from "./pricing-engine";

export const DEMO_SHOP_ID = "demo.myshopify.com";
export const isDemoMode = () => process.env.DEMO_MODE === "1";

export type JobStatus = "PREVIEW" | "APPLIED" | "PARTIAL" | "ROLLED_BACK" | "DISCARDED";

export interface JobRecord {
  id: string;
  shopId: string;
  status: JobStatus;
  mode: "DRY_RUN" | "LIVE";
  summary: DecisionSummary;
  changes: PriceDecision[];
  createdAt: string;
  appliedAt: string | null;
  rolledBackAt: string | null;
}

interface MemoryState {
  rules: PricingRule[];
  guardrails: Guardrails;
  variants: VariantInput[];
  competitors: CompetitorRow[];
  jobs: JobRecord[];
}

const globalRef = globalThis as typeof globalThis & {
  __pricepilotMemory?: MemoryState;
  __pricepilotPrisma?: PrismaClient;
};

function memory(): MemoryState {
  if (!globalRef.__pricepilotMemory) {
    globalRef.__pricepilotMemory = {
      rules: defaultRules(),
      guardrails: { ...DEFAULT_GUARDRAILS },
      variants: mergeCompetitorPrices(DEMO_VARIANTS, DEMO_COMPETITORS),
      competitors: [...DEMO_COMPETITORS],
      jobs: [],
    };
  }
  return globalRef.__pricepilotMemory;
}

function prisma(): PrismaClient {
  if (!globalRef.__pricepilotPrisma) globalRef.__pricepilotPrisma = new PrismaClient();
  return globalRef.__pricepilotPrisma;
}

async function ensureShop(shopId: string) {
  await prisma().shop.upsert({
    where: { id: shopId },
    update: {},
    create: { id: shopId },
  });
}

export async function loadState(shopId: string): Promise<{
  rules: PricingRule[];
  guardrails: Guardrails;
  competitors: CompetitorRow[];
}> {
  if (isDemoMode()) {
    const m = memory();
    return { rules: m.rules, guardrails: m.guardrails, competitors: m.competitors };
  }
  await ensureShop(shopId);
  const shop = await prisma().shop.findUniqueOrThrow({ where: { id: shopId } });
  const competitors = await prisma().competitorPrice.findMany({
    where: { shopId },
    orderBy: { updatedAt: "desc" },
  });
  return {
    rules: shop.rulesJson
      ? (JSON.parse(shop.rulesJson) as PricingRule[])
      : defaultRules(),
    guardrails: shop.guardrailsJson
      ? (JSON.parse(shop.guardrailsJson) as Guardrails)
      : { ...DEFAULT_GUARDRAILS },
    competitors: competitors.map((c) => ({
      sku: c.sku,
      price: c.price,
      currency: c.currency,
      url: c.url ?? undefined,
      source: c.source,
    })),
  };
}

export async function loadVariants(shopId: string): Promise<VariantInput[]> {
  if (isDemoMode()) return memory().variants;
  // 真实店铺的变体由 Shopify Admin API 拉取，见 shopify.server.ts
  return [];
}

export async function saveRules(
  shopId: string,
  rules: PricingRule[],
  guardrails: Guardrails,
): Promise<void> {
  if (isDemoMode()) {
    memory().rules = rules;
    memory().guardrails = guardrails;
    return;
  }
  await ensureShop(shopId);
  await prisma().shop.update({
    where: { id: shopId },
    data: {
      rulesJson: JSON.stringify(rules),
      guardrailsJson: JSON.stringify(guardrails),
    },
  });
}

export async function saveCompetitors(
  shopId: string,
  rows: CompetitorRow[],
  replace = true,
): Promise<number> {
  if (isDemoMode()) {
    const m = memory();
    if (replace) m.competitors = [...rows];
    else {
      const map = new Map(m.competitors.map((r) => [r.sku.toUpperCase(), r]));
      rows.forEach((r) => map.set(r.sku.toUpperCase(), r));
      m.competitors = [...map.values()];
    }
    m.variants = mergeCompetitorPrices(m.variants, m.competitors);
    return m.competitors.length;
  }
  await ensureShop(shopId);
  if (replace) await prisma().competitorPrice.deleteMany({ where: { shopId } });
  for (const row of rows) {
    await prisma().competitorPrice.upsert({
      where: { shopId_sku: { shopId, sku: row.sku } },
      update: {
        price: row.price,
        currency: row.currency,
        url: row.url ?? null,
        source: row.source,
      },
      create: {
        shopId,
        sku: row.sku,
        price: row.price,
        currency: row.currency,
        url: row.url ?? null,
        source: row.source,
      },
    });
  }
  return prisma().competitorPrice.count({ where: { shopId } });
}

export async function createJob(shopId: string, job: JobRecord): Promise<JobRecord> {
  if (isDemoMode()) {
    memory().jobs.unshift(job);
    return job;
  }
  await ensureShop(shopId);
  await prisma().job.create({
    data: {
      id: job.id,
      shopId,
      status: job.status,
      mode: job.mode,
      summary: job.summary as unknown as object,
      changesJson: JSON.stringify(job.changes),
      changes: {
        create: job.changes.map((c) => ({
          productId: c.productId,
          variantId: c.variantId,
          title: c.title,
          sku: c.sku,
          beforePrice: c.beforePrice,
          afterPrice: c.afterPrice,
          beforeCompareAt: c.beforeCompareAt,
          afterCompareAt: c.afterCompareAt,
          cost: c.cost,
          inventory: c.inventory,
          competitorPrice: c.competitorPrice,
          reason: c.reason as unknown as object,
          warnings: c.warnings as unknown as object,
          status: c.changed ? "PENDING" : "SKIPPED",
        })),
      },
    },
  });
  return job;
}

export async function updateJob(shopId: string, job: JobRecord): Promise<void> {
  if (isDemoMode()) {
    const m = memory();
    const idx = m.jobs.findIndex((j) => j.id === job.id);
    if (idx >= 0) m.jobs[idx] = job;
    return;
  }
  await prisma().job.update({
    where: { id: job.id },
    data: {
      status: job.status,
      summary: job.summary as unknown as object,
      changesJson: JSON.stringify(job.changes),
      appliedAt: job.appliedAt ? new Date(job.appliedAt) : null,
      rolledBackAt: job.rolledBackAt ? new Date(job.rolledBackAt) : null,
    },
  });
}

export async function getJob(shopId: string, id: string): Promise<JobRecord | null> {
  if (isDemoMode()) return memory().jobs.find((j) => j.id === id) ?? null;
  const job = await prisma().job.findFirst({ where: { id, shopId } });
  if (!job) return null;
  return {
    id: job.id,
    shopId: job.shopId,
    status: job.status as JobStatus,
    mode: job.mode as "DRY_RUN" | "LIVE",
    summary: job.summary as unknown as DecisionSummary,
    changes: job.changesJson
      ? (JSON.parse(job.changesJson) as PriceDecision[])
      : [],
    createdAt: job.createdAt.toISOString(),
    appliedAt: job.appliedAt?.toISOString() ?? null,
    rolledBackAt: job.rolledBackAt?.toISOString() ?? null,
  };
}

export async function listJobs(shopId: string, limit = 20): Promise<JobRecord[]> {
  if (isDemoMode()) return memory().jobs.slice(0, limit);
  const jobs = await prisma().job.findMany({
    where: { shopId },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return jobs.map((job) => ({
    id: job.id,
    shopId: job.shopId,
    status: job.status as JobStatus,
    mode: job.mode as "DRY_RUN" | "LIVE",
    summary: job.summary as unknown as DecisionSummary,
    changes: job.changesJson ? (JSON.parse(job.changesJson) as PriceDecision[]) : [],
    createdAt: job.createdAt.toISOString(),
    appliedAt: job.appliedAt?.toISOString() ?? null,
    rolledBackAt: job.rolledBackAt?.toISOString() ?? null,
  }));
}

/** Demo 模式下把变更写回内存中的商品价格（真实店铺走 Shopify API） */
export async function applyJobInDemo(shopId: string, job: JobRecord): Promise<void> {
  if (!isDemoMode()) return;
  const m = memory();
  for (const change of job.changes.filter((c) => c.changed && c.afterPrice > 0)) {
    const variant = m.variants.find((v) => v.variantId === change.variantId);
    if (!variant) continue;
    variant.currentPrice = change.afterPrice;
    variant.compareAtPrice = change.afterCompareAt;
  }
}

export async function revertJobInDemo(shopId: string, job: JobRecord): Promise<void> {
  if (!isDemoMode()) return;
  const m = memory();
  for (const change of job.changes.filter((c) => c.changed)) {
    const variant = m.variants.find((v) => v.variantId === change.variantId);
    if (!variant) continue;
    variant.currentPrice = change.beforePrice;
    variant.compareAtPrice = change.beforeCompareAt;
  }
}
