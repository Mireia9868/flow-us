import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  DataTable,
  InlineStack,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { buildPreview } from "~/services/jobs.server";
import {
  isDemoMode,
  listJobs,
  loadState,
  loadVariants,
  saveRules,
} from "~/services/repository.server";
import {
  authenticateAdmin,
  fetchCatalogVariants,
  resolveShopId,
} from "~/services/shopify.server";
import type { Guardrails, PricingRule } from "~/services/pricing-engine";

export const meta: MetaFunction = () => [{ title: "规则与预览 · PricePilot" }];

type ActionData = { saved: boolean; error: string | null };

export async function loader({ request }: LoaderFunctionArgs) {
  const shopId = await resolveShopId(request);
  const state = await loadState(shopId);
  const jobs = await listJobs(shopId, 5);
  const { admin } = await authenticateAdmin(request);
  const catalog = isDemoMode()
    ? await loadVariants(shopId)
    : await fetchCatalogVariants(admin!, state.competitors);
  const missingCost = catalog.filter((v) => v.cost == null).length;
  return json({
    demo: isDemoMode(),
    rules: state.rules,
    guardrails: state.guardrails,
    competitorCount: state.competitors.length,
    variantCount: catalog.length,
    missingCost,
    recent: jobs.map((j) => ({
      id: j.id,
      status: j.status,
      createdAt: j.createdAt,
      changed: j.summary.changed,
      warnings: j.summary.warnings,
    })),
  });
}

export async function action({ request }: ActionFunctionArgs) {
  const shopId = await resolveShopId(request);
  const fd = await request.formData();
  const intent = String(fd.get("intent") ?? "");

  if (intent === "preview") {
    const job = await buildPreview(request, shopId);
    return redirect(`/app/preview/${job.id}`);
  }

  if (intent === "save") {
    try {
      const rules = JSON.parse(String(fd.get("rules") ?? "[]")) as PricingRule[];
      const guardrails: Guardrails = {
        paymentFeePct: Number(fd.get("paymentFeePct") ?? 2.9),
        fixedFeePerOrder: Number(fd.get("fixedFeePerOrder") ?? 0.3),
        maxChangePct: Number(fd.get("maxChangePct") ?? 50),
        resolutionMode: String(fd.get("resolutionMode") ?? "FIRST_MATCH") as Guardrails["resolutionMode"],
        minAbsPrice: Number(fd.get("minAbsPrice") ?? 0.5),
      };
      await saveRules(shopId, rules, guardrails);
      return json<ActionData>({ saved: true, error: null });
    } catch (error) {
      return json<ActionData>({
        saved: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return json<ActionData>({ saved: false, error: "未知操作" });
}

const STRATEGY_LABEL: Record<string, string> = {
  INVENTORY: "库存",
  MARGIN: "毛利",
  COMPETITOR: "竞品",
};

function describeConditions(rule: PricingRule): string {
  const c = rule.conditions;
  const parts: string[] = [];
  if (c.inventoryMax != null) parts.push(`库存 ≤ ${c.inventoryMax}`);
  if (c.inventoryMin != null) parts.push(`库存 ≥ ${c.inventoryMin}`);
  if (c.marginMax != null) parts.push(`毛利率 ≤ ${Math.round(c.marginMax * 100)}%`);
  if (c.marginMin != null) parts.push(`毛利率 ≥ ${Math.round(c.marginMin * 100)}%`);
  if (c.competitorGapPct != null) parts.push(`竞品价差 ≥ ${c.competitorGapPct}%`);
  if (c.skus?.length) parts.push(`SKU ${c.skus.length} 个`);
  if (c.tags?.length) parts.push(`标签 ${c.tags.join("/")}`);
  return parts.join(" · ") || "全站商品";
}

function describeSettings(rule: PricingRule): string {
  const s = rule.settings;
  switch (s.action) {
    case "ADJUST_PRICE":
      return `调价 ${s.value}%`;
    case "SET_PRICE":
      return `目标价 ${s.value}`;
    case "ACHIEVE_MARGIN":
      return `目标毛利率 ${Math.round((s.value ?? 0) * 100)}%`;
    case "MATCH_COMPETITOR":
      return `竞品价 ${s.matchOffsetPct ?? 0}%`;
    case "SET_DISCOUNT":
      return `展示折扣 ${s.discountPctOverride ?? s.value ?? 10}%`;
    default:
      return s.action;
  }
}

export default function RulesPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as ActionData | undefined;
  const [rulesText, setRulesText] = useState(JSON.stringify(data.rules, null, 2));
  const [feePct, setFeePct] = useState(String(data.guardrails.paymentFeePct));
  const [fixedFee, setFixedFee] = useState(String(data.guardrails.fixedFeePerOrder));
  const [maxChange, setMaxChange] = useState(String(data.guardrails.maxChangePct));
  const [minAbs, setMinAbs] = useState(String(data.guardrails.minAbsPrice ?? 0.5));
  const [resolution, setResolution] = useState(data.guardrails.resolutionMode);

  const rows = data.rules.map((r) => [
    <Text key="n" variant="bodyMd" fontWeight="semibold" as="span">{r.name}</Text>,
    <Badge key="s">{STRATEGY_LABEL[r.strategy] ?? r.strategy}</Badge>,
    String(r.priority),
    describeConditions(r),
    describeSettings(r),
    r.enabled ? <Badge key="e" tone="success">启用</Badge> : <Badge key="e">停用</Badge>,
  ]);

  return (
    <BlockStack gap="500">
      {data.demo ? (
        <Banner tone="warning" title="演示数据">
          <p>当前展示 12 个样例变体、{data.competitorCount} 条竞品价。所有操作只影响本地内存，不会写回真实店铺。</p>
        </Banner>
      ) : null}

      {data.missingCost > 0 ? (
        <Banner tone="warning" title={`${data.missingCost} 个变体未填写单位成本`}>
          <p>
            毛利保护与毛利底线依赖 Shopify 后台的单位成本（inventoryItem.unitCost）。未填写成本的变体会跳过所有毛利规则，仅在预览表标记警告。请先在 Shopify 后台补齐成本，或改用库存/竞品规则。
          </p>
        </Banner>
      ) : null}

      {actionData?.saved ? (
        <Banner tone="success" title="配置已保存">
          <p>下一次生成预览时会使用新规则。</p>
        </Banner>
      ) : null}
      {actionData?.error ? (
        <Banner tone="critical" title="保存失败">
          <p>{actionData.error}</p>
        </Banner>
      ) : null}

      <Card>
        <BlockStack gap="400">
          <InlineStack align="space-between" blockAlign="center">
            <Text variant="headingMd" as="h2">定价规则</Text>
            <Form method="post">
              <input type="hidden" name="intent" value="preview" />
              <Button submit variant="primary">生成价格预览</Button>
            </Form>
          </InlineStack>
          <Text variant="bodySm" tone="subdued" as="p">
            规则按 priority 从小到大执行。默认策略：库存清仓 → 毛利保护 → 竞品跟随。
          </Text>
          <DataTable
            columnContentTypes={["text", "text", "numeric", "text", "text", "text"]}
            headings={["规则", "信号", "优先级", "命中条件", "动作", "状态"]}
            rows={rows}
          />
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="400">
          <Text variant="headingMd" as="h2">护栏参数</Text>
          <Text variant="bodySm" tone="subdued" as="p">
            支付手续费与固定费用用于计算净毛利；单次调价幅度上限防止规则失控。
          </Text>
          <Form method="post">
            <input type="hidden" name="intent" value="save" />
            <BlockStack gap="400">
              <TextField
                label="规则配置（JSON）"
                helpText="可直接修改条件、动作、毛利底线、尾数策略。字段说明见 README。"
                multiline={14}
                name="rules"
                value={rulesText}
                onChange={setRulesText}
                autoComplete="off"
              />
              <InlineStack gap="300">
                <TextField label="支付手续费 %" name="paymentFeePct" value={feePct} onChange={setFeePct} type="number" autoComplete="off" />
                <TextField label="每单固定费用" name="fixedFeePerOrder" value={fixedFee} onChange={setFixedFee} type="number" autoComplete="off" />
                <TextField label="单次调价上限 %" name="maxChangePct" value={maxChange} onChange={setMaxChange} type="number" autoComplete="off" />
                <TextField label="最低绝对价格" name="minAbsPrice" value={minAbs} onChange={setMinAbs} type="number" autoComplete="off" />
                <Select
                  label="多规则冲突"
                  name="resolutionMode"
                  options={[
                    { label: "按优先级首个命中", value: "FIRST_MATCH" },
                    { label: "取最低目标价", value: "LOWEST" },
                    { label: "取最高目标价", value: "HIGHEST" },
                  ]}
                  value={resolution}
                  onChange={(value) => setResolution(value as Guardrails["resolutionMode"])}
                />
              </InlineStack>
              <InlineStack>
                <Button submit variant="primary">保存配置</Button>
              </InlineStack>
            </BlockStack>
          </Form>
        </BlockStack>
      </Card>

      <Card>
        <BlockStack gap="300">
          <Text variant="headingMd" as="h2">最近任务</Text>
          {data.recent.length === 0 ? (
            <Text variant="bodySm" tone="subdued" as="p">还没有任务。点击「生成价格预览」开始。</Text>
          ) : (
            <DataTable
              columnContentTypes={["text", "text", "text", "numeric", "numeric"]}
              headings={["任务", "状态", "创建时间", "影响变体", "警告"]}
              rows={data.recent.map((j) => [
                <Link key="l" to={`/app/preview/${j.id}`}>{j.id}</Link>,
                j.status,
                new Date(j.createdAt).toLocaleString("zh-CN"),
                String(j.changed),
                String(j.warnings),
              ])}
            />
          )}
          <Box>
            <Link to="/app/history">查看全部历史 →</Link>
          </Box>
        </BlockStack>
      </Card>
    </BlockStack>
  );
}
