import { evaluateAll, summarize } from "./pricing-engine";
import {
  applyJobInDemo,
  createJob,
  getJob,
  isDemoMode,
  loadState,
  loadVariants,
  revertJobInDemo,
  updateJob,
  type JobRecord,
} from "./repository.server";
import { authenticateAdmin, applyDecisions, fetchCatalogVariants } from "./shopify.server";

function newJobId(): string {
  return `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 生成预览任务：计算所有变体的目标价，但不写回店铺 */
export async function buildPreview(request: Request, shopId: string): Promise<JobRecord> {
  const state = await loadState(shopId);
  const { admin } = await authenticateAdmin(request);
  const variants = isDemoMode()
    ? await loadVariants(shopId)
    : await fetchCatalogVariants(admin!, state.competitors);
  if (variants.length === 0) {
    throw new Error("未读取到商品变体，请确认店铺有在售商品");
  }
  const decisions = evaluateAll(variants, state.rules, state.guardrails);
  const job: JobRecord = {
    id: newJobId(),
    shopId,
    status: "PREVIEW",
    mode: isDemoMode() ? "DRY_RUN" : "LIVE",
    summary: summarize(decisions),
    changes: decisions,
    createdAt: new Date().toISOString(),
    appliedAt: null,
    rolledBackAt: null,
  };
  return createJob(shopId, job);
}

/** 确认应用：Demo 写回内存，真实店铺写回 Shopify */
export async function applyJob(
  request: Request,
  shopId: string,
  jobId: string,
): Promise<{ job: JobRecord; applied: number; failed: Array<{ variantId: string; message: string }> }> {
  const job = await getJob(shopId, jobId);
  if (!job) throw new Error("任务不存在");
  if (job.status !== "PREVIEW") throw new Error("该任务已处理，不能重复应用");

  let applied = 0;
  let failed: Array<{ variantId: string; message: string }> = [];

  if (isDemoMode()) {
    applied = job.changes.filter((c) => c.changed).length;
    await applyJobInDemo(shopId, job);
  } else {
    const { admin } = await authenticateAdmin(request);
    const result = await applyDecisions(admin!, job.changes, "forward");
    applied = result.applied;
    failed = result.failed;
  }

  job.status = failed.length === 0 ? "APPLIED" : "PARTIAL";
  job.appliedAt = new Date().toISOString();
  await updateJob(shopId, job);
  return { job, applied, failed };
}

/** 回滚：把任务里的 before 值写回 */
export async function rollbackJob(
  request: Request,
  shopId: string,
  jobId: string,
): Promise<{ job: JobRecord; applied: number; failed: Array<{ variantId: string; message: string }> }> {
  const job = await getJob(shopId, jobId);
  if (!job) throw new Error("任务不存在");
  if (job.status !== "APPLIED" && job.status !== "PARTIAL") {
    throw new Error("只有已应用的任务可以回滚");
  }

  let applied = 0;
  let failed: Array<{ variantId: string; message: string }> = [];

  if (isDemoMode()) {
    applied = job.changes.filter((c) => c.changed).length;
    await revertJobInDemo(shopId, job);
  } else {
    const { admin } = await authenticateAdmin(request);
    const result = await applyDecisions(admin!, job.changes, "reverse");
    applied = result.applied;
    failed = result.failed;
  }

  job.status = failed.length === 0 ? "ROLLED_BACK" : "PARTIAL";
  job.rolledBackAt = new Date().toISOString();
  await updateJob(shopId, job);
  return { job, applied, failed };
}
