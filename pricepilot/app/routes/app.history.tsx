import type { LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, useLoaderData } from "@remix-run/react";
import { Badge, BlockStack, Card, DataTable, Text } from "@shopify/polaris";
import { listJobs } from "~/services/repository.server";
import { resolveShopId } from "~/services/shopify.server";

export const meta: MetaFunction = () => [{ title: "变更历史 · PricePilot" }];

export async function loader({ request }: LoaderFunctionArgs) {
  const shopId = await resolveShopId(request);
  const jobs = await listJobs(shopId, 50);
  return json({
    jobs: jobs.map((j) => ({
      id: j.id,
      status: j.status,
      mode: j.mode,
      createdAt: j.createdAt,
      appliedAt: j.appliedAt,
      rolledBackAt: j.rolledBackAt,
      changed: j.summary.changed,
      warnings: j.summary.warnings,
    })),
  });
}

export default function HistoryPage() {
  const { jobs } = useLoaderData<typeof loader>();
  return (
    <BlockStack gap="400">
      <Card>
        <BlockStack gap="300">
          <Text variant="headingMd" as="h2">变更历史（最近 50 批）</Text>
          <Text variant="bodySm" tone="subdued" as="p">
            每批任务都保存了变更前快照，可在任务详情页一键回滚。
          </Text>
          {jobs.length === 0 ? (
            <Text variant="bodySm" tone="subdued" as="p">暂无历史任务。</Text>
          ) : (
            <DataTable
              columnContentTypes={["text", "text", "text", "text", "numeric", "numeric"]}
              headings={["任务 ID", "状态", "创建时间", "应用时间", "变体数", "警告"]}
              rows={jobs.map((j) => [
                <Link key="id" to={`/app/preview/${j.id}`}>{j.id}</Link>,
                <Badge key="s" tone={j.status === "APPLIED" ? "success" : j.status === "ROLLED_BACK" ? "info" : undefined}>
                  {j.status}
                </Badge>,
                new Date(j.createdAt).toLocaleString("zh-CN"),
                j.appliedAt ? new Date(j.appliedAt).toLocaleString("zh-CN") : "—",
                String(j.changed),
                String(j.warnings),
              ])}
            />
          )}
        </BlockStack>
      </Card>
    </BlockStack>
  );
}
