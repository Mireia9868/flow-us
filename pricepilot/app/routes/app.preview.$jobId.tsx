import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  DataTable,
  InlineStack,
  Text,
} from "@shopify/polaris";
import { applyJob, rollbackJob } from "~/services/jobs.server";
import { getJob, updateJob } from "~/services/repository.server";
import { resolveShopId } from "~/services/shopify.server";

export const meta: MetaFunction = () => [{ title: "价格预览 · PricePilot" }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const shopId = await resolveShopId(request);
  const job = await getJob(shopId, params.jobId!);
  if (!job) throw new Response("任务不存在", { status: 404 });
  return json({ job });
}

export async function action({ request, params }: ActionFunctionArgs) {
  const shopId = await resolveShopId(request);
  const fd = await request.formData();
  const intent = String(fd.get("intent") ?? "");
  try {
    if (intent === "apply") await applyJob(request, shopId, params.jobId!);
    if (intent === "rollback") await rollbackJob(request, shopId, params.jobId!);
    if (intent === "discard") {
      const job = await getJob(shopId, params.jobId!);
      if (job && job.status === "PREVIEW") {
        job.status = "DISCARDED";
        await updateJob(shopId, job);
      }
    }
    return redirect(`/app/preview/${params.jobId}`);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) });
  }
}

const money = (n: number | null | undefined) => (n == null ? "—" : `$${n.toFixed(2)}`);
const pct = (n: number | null | undefined) => (n == null ? "—" : `${(n * 100).toFixed(1)}%`);

export default function PreviewPage() {
  const { job } = useLoaderData<typeof loader>();
  const summary = job.summary;
  const missingCost = job.changes.filter((d) => d.cost == null).length;
  const visible = job.changes.slice(0, 100);

  const tone = job.status === "APPLIED" ? "success"
    : job.status === "ROLLED_BACK" ? "info"
    : job.status === "PARTIAL" ? "warning"
    : job.status === "PREVIEW" ? "warning" : undefined;

  return (
    <BlockStack gap="500">
      <InlineStack align="space-between" blockAlign="center">
        <BlockStack gap="100">
          <Text variant="headingLg" as="h2">价格变更预览</Text>
          <Text variant="bodySm" tone="subdued" as="p">
            任务 {job.id} · 创建于 {new Date(job.createdAt).toLocaleString("zh-CN")}
          </Text>
        </BlockStack>
        <Badge tone={tone}>{job.status}</Badge>
      </InlineStack>

      <Banner tone={tone} title={
        job.status === "PREVIEW" ? "仅预览，尚未写回店铺"
          : job.status === "APPLIED" ? "已应用全部变更"
          : job.status === "ROLLED_BACK" ? "已回滚到变更前价格"
          : "部分变更处理失败，请检查下方警告"
      }>
        <p>
          共 {summary.total} 个变体，{summary.changed} 个将变更（降价 {summary.priceDown} / 涨价 {summary.priceUp}）。
          平均毛利率 {summary.avgMarginBefore ?? "—"}% → {summary.avgMarginAfter ?? "—"}%。
          警告 {summary.warnings} 条。
          {missingCost > 0 ? ` 其中 ${missingCost} 个变体未填单位成本，已跳过毛利规则。` : ""}
        </p>
      </Banner>

      <Banner tone="info" title="合规检查">
        <p>
          若使用 compare-at price 展示折扣，请确认该价格是商品在过去 30 天的真实成交价（EU Omnibus 要求；土耳其为 10 天）。
          单批次应用前建议先在 20–50 个商品上验证。
        </p>
      </Banner>

      <Card>
        <BlockStack gap="400">
          <InlineStack gap="300">
            {job.status === "PREVIEW" ? (
              <>
                <Form method="post">
                  <input type="hidden" name="intent" value="apply" />
                  <Button submit variant="primary" disabled={summary.changed === 0}>
                    {`确认应用 ${summary.changed} 项变更`}
                  </Button>
                </Form>
                <Form method="post">
                  <input type="hidden" name="intent" value="discard" />
                  <Button submit>放弃</Button>
                </Form>
              </>
            ) : null}
            {job.status === "APPLIED" || job.status === "PARTIAL" ? (
              <Form method="post">
                <input type="hidden" name="intent" value="rollback" />
                <Button submit variant="primary">回滚此批次</Button>
              </Form>
            ) : null}
            <Link to="/app">← 返回规则配置</Link>
          </InlineStack>

          {job.changes.length > 100 ? (
            <Text variant="bodySm" tone="subdued" as="p">表格仅显示前 100 行，共 {job.changes.length} 行。</Text>
          ) : null}

          <DataTable
            columnContentTypes={["text", "text", "numeric", "text", "text", "text", "text", "text", "text"]}
            headings={[
              "商品 / SKU", "库存", "成本", "竞品价", "原价", "新价",
              "毛利率", "命中规则", "警告",
            ]}
            rows={visible.map((d) => {
              const priceDown = d.afterPrice < d.beforePrice;
              return [
                <Box key="t">
                  <Text variant="bodySm" fontWeight="semibold" as="span">{d.title}</Text>
                  <Text variant="bodySm" tone="subdued" as="span">{d.sku ?? "—"}</Text>
                </Box>,
                String(d.inventory),
                money(d.cost),
                money(d.competitorPrice),
                money(d.beforePrice),
                <Text key="p" variant="bodySm" as="span" tone={priceDown ? "critical" : d.afterPrice > d.beforePrice ? "success" : undefined}>
                  {money(d.afterPrice)}{d.afterCompareAt != null ? ` (划线 ${money(d.afterCompareAt)})` : ""}
                </Text>,
                `${pct(d.marginBefore)} → ${pct(d.marginAfter)}`,
                d.reason,
                d.warnings.length ? (
                  <Text key="w" variant="bodySm" as="span" tone="subdued">
                    {d.warnings.join("；")}
                  </Text>
                ) : "—",
              ];
            })}
          />
        </BlockStack>
      </Card>
    </BlockStack>
  );
}
