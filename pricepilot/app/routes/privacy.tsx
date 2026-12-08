import type { MetaFunction } from "@remix-run/node";
import { Box, BlockStack, Card, Text } from "@shopify/polaris";

export const meta: MetaFunction = () => [
  { title: "隐私政策 · PricePilot" },
  { name: "robots", content: "index,follow" },
];

/**
 * 公开路由，不走 Shopify 认证。
 * 用于 App Store listing 的隐私政策链接：https://pricepilot.fly.dev/privacy
 */
export default function PrivacyPage() {
  return (
    <Box maxWidth="760px" padding="500">
      <BlockStack gap="400">
        <BlockStack gap="100">
          <Text variant="heading2xl" as="h1">PricePilot 隐私政策</Text>
          <Text variant="bodySm" tone="subdued" as="p">最后更新：2026-12-09</Text>
        </BlockStack>

        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">我们收集什么数据</Text>
            <Text variant="bodyMd" as="p">
              PricePilot 只读取并写入你的 Shopify 店铺商品数据：商品标题、SKU、售价、划线价、库存数量、单位成本（inventoryItem.unitCost）与商品标签。我们也会保存你导入的竞品价格（SKU 与价格）和每次改价的预览/快照记录，用于提供回滚功能。
            </Text>
            <Text variant="bodyMd" as="p">
              <strong>我们不访问客户数据。</strong>本应用不读取订单、客户姓名、地址、电话、邮箱或任何可识别个人的信息，属于 Shopify 客户数据保护等级 0（Level 0）。
            </Text>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">数据如何使用</Text>
            <Text variant="bodyMd" as="p">
              收集的数据仅用于：(1) 按库存、毛利、竞品三类信号计算目标价格；(2) 生成价格变更预览；(3) 在确认后写回 Shopify 商品变体价格；(4) 提供一键回滚。我们不会将店铺数据用于其他用途，不会出售或共享给第三方，也不会用于训练模型。
            </Text>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">数据存储与保留</Text>
            <Text variant="bodyMd" as="p">
              数据存储在我们自有的数据库中（SQLite 持久化卷）。会话令牌（access token）用于维持应用授权；改价快照保留用于回滚。你可以随时卸载应用——卸载时我们会通过 <code>app/uninstalled</code> webhook 删除该店铺的会话与全部本地数据。店铺卸载 48 小时后，<code>shop/redact</code> webhook 会再次确认清理。
            </Text>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">竞品价格与第三方</Text>
            <Text variant="bodyMd" as="p">
              竞品价格由你通过 CSV 或 Shopify metafield 自行导入。本应用不抓取第三方网站，不向任何比价服务发送数据。
            </Text>
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text variant="headingMd" as="h2">你的权利与联系方式</Text>
            <Text variant="bodyMd" as="p">
              你可以随时在应用内修改或删除竞品价格数据、放弃未应用的预览任务；卸载应用即触发全部数据删除。如对数据处理有疑问，可通过 GitHub 仓库 <code>Mireia9868/flow-us</code> 的 issue 联系我们。
            </Text>
          </BlockStack>
        </Card>

        <Text variant="bodySm" tone="subdued" as="p">
          本政策依据 Shopify 隐私要求编写，仅说明本应用的数据实践，不构成法律建议。
        </Text>
      </BlockStack>
    </Box>
  );
}
