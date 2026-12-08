import { useState, type ReactNode } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  DataTable,
  Text,
  TextField,
} from "@shopify/polaris";
import { parseCompetitorCsv, toCsv } from "~/services/csv";
import { loadState, saveCompetitors } from "~/services/repository.server";
import { resolveShopId } from "~/services/shopify.server";

export const meta: MetaFunction = () => [{ title: "竞品价格 · PricePilot" }];

type ActionData = { count: number; errors: string[]; saved: boolean };

const EXAMPLE = `sku,price,currency,url,source
AUR-BLK,74.99,USD,https://competitor.com/aur-blk,CSV
AUR-WHT,73.50,USD,,CSV
ECH-MINI,35.90,USD,,CSV`;

export async function loader({ request }: LoaderFunctionArgs) {
  const shopId = await resolveShopId(request);
  const state = await loadState(shopId);
  return json({ rows: state.competitors });
}

export async function action({ request }: ActionFunctionArgs) {
  const shopId = await resolveShopId(request);
  const fd = await request.formData();
  const text = String(fd.get("csv") ?? "");
  const replace = String(fd.get("mode") ?? "replace") === "replace";
  const { rows, errors } = parseCompetitorCsv(text);
  if (rows.length === 0) {
    return json<ActionData>({ count: 0, errors: errors.length ? errors : ["没有可导入的数据"], saved: false });
  }
  const count = await saveCompetitors(shopId, rows, replace);
  return json<ActionData>({ count, errors, saved: true });
}

export default function CompetitorsPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as ActionData | undefined;
  const [csv, setCsv] = useState(EXAMPLE);

  return (
    <BlockStack gap="500">
      <Banner tone="info" title="竞品价来源">
        <p>
          使用 CSV 按 SKU 导入竞品售价，或把竞品价写入 Shopify metafield
          （namespace: <code>pricepilot</code>，key: <code>competitor_price</code>，值：数字）。
          系统不抓取第三方网站，避免爬虫与合规风险。
        </p>
      </Banner>

      {actionData?.saved ? (
        <Banner tone="success" title={`已保存 ${actionData.count} 条竞品价`}>
          <p>下一次生成预览时会使用新价格。</p>
        </Banner>
      ) : null}
      {actionData?.errors?.length ? (
        <Banner tone="warning" title="部分行未导入">
          <p>{actionData.errors.join("；")}</p>
        </Banner>
      ) : null}

      <Card>
        <BlockStack gap="400">
          <Text variant="headingMd" as="h2">导入竞品价格</Text>
          <Text variant="bodySm" tone="subdued" as="p">
            列顺序：sku, price, currency, url, source。重复 SKU 保留最后一条。
          </Text>
          <BlockStack gap="300">
            <TextField
                label="CSV 内容"
                name="csv"
                multiline={10}
                value={csv}
                onChange={setCsv}
                autoComplete="off"
                helpText="也可以从本地表格复制粘贴。"
              />
              <div style={{ display: "flex", gap: 12 }}>
                <Form method="post">
                  <input type="hidden" name="csv" value={csv} />
                  <input type="hidden" name="mode" value="replace" />
                  <Button submit variant="primary">替换全部</Button>
                </Form>
                <Form method="post">
                  <input type="hidden" name="csv" value={csv} />
                  <input type="hidden" name="mode" value="merge" />
                  <Button submit>追加 / 覆盖同 SKU</Button>
                </Form>
              </div>
          </BlockStack>
          <Text variant="bodySm" tone="subdued" as="p">
            当前导出示例：<code>{toCsv(data.rows.slice(0, 2)).replace(/\n/g, " | ")}</code>
          </Text>
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <InlineStack align="space-between">
            <Text variant="headingMd" as="h2">已导入竞品价（{data.rows.length}）</Text>
            <Badge>{`${data.rows.length} SKU`}</Badge>
          </InlineStack>
          {data.rows.length === 0 ? (
            <Text variant="bodySm" tone="subdued" as="p">暂无竞品价。</Text>
          ) : (
            <DataTable
              columnContentTypes={["text", "numeric", "text", "text", "text"]}
              headings={["SKU", "竞品价", "币种", "来源", "链接"]}
              rows={data.rows.map((r) => [
                r.sku,
                `$${r.price.toFixed(2)}`,
                r.currency,
                r.source,
                r.url ? <a key="u" href={r.url} target="_blank" rel="noreferrer">查看</a> : "—",
              ])}
            />
          )}
        </BlockStack>
      </Card>
    </BlockStack>
  );
}

function InlineStack({ children, align }: { children: ReactNode; align?: string }) {
  return <div style={{ display: "flex", justifyContent: align === "space-between" ? "space-between" : "flex-start" }}>{children}</div>;
}
