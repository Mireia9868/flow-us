# PricePilot · Shopify 批量改价与折扣策略插件

面向独立站商家：把「批量改价」「竞品比价」「折扣展示」三件事收进一个 App，用库存、毛利、竞品三类信号驱动定价，并且每一步都能预览、快照、回滚。

---

## 1. 竞品调研结论（2026-12-07）

| 类别 | 代表产品 | 评分/评论 | 定价 | 缺口 |
|---|---|---|---|---|
| 批量改价 | Bulk Price Editor Pro | 4.5 / 160 | $40–60/年 | 无信号驱动；近期有改价出错差评 |
| 批量改价 | Smart Bulk Price Editor | 4.4 / 18 | 免费版 100 产品，约 $15/月 | 有黑五排程未按时恢复的差评 |
| 批量改价 | SA Bulk Product Editor & Price | 4.8 / 245 | 约 $18.5–74.5/月 | 全站误改风险高 |
| 竞品比价 | Price AI – Dynamic Pricing | — | 免费 5 产品；$35–185/月 | 按跟踪 SKU 收费，成本高 |
| 竞品比价 | PricePirate | 5.0 / 7 | $29–299/月 | 变体级策略好，但多平台需 $299 |
| 竞品比价 | PriceRest / Pricefy / PriceMole / Prisync | — | $39–49/月起 | 偏大卖 / 多平台场景 |
| 折扣 | Advanced Automatic Discounts | 4.8 / 39 | 约 $92–186/月 | 与定价规则割裂 |
| 折扣 | Dealeasy Volume Discounts | 4.9 / 664 | 免费 5 个，约 $17/月 | 不做价格计算 |

**产品切入点**：三类工具割裂、毛利只有底价保护而缺少完整单位经济、安全机制是差评重灾区、竞品数据来源过重、EU 30 天最低价合规被忽略。

---

## 2. 核心能力

- **批量改价**：按百分比、固定目标价、目标毛利率、竞品价偏移计算目标价。
- **三类信号**：
  - 库存：`inventoryMax` / `inventoryMin` 触发清仓或保护。
  - 毛利：净毛利 = 售价 × (1 − 支付手续费率) − 每单固定费用 − 成本；毛利率低于阈值时反推目标价。
  - 竞品：按 SKU 导入竞品价，支持相对竞品的加/减百分比。
- **折扣展示**：`compareAtMode: "BEFORE_PRICE"` 在降价时自动把原价写为划线价。
- **护栏**：最低毛利率、最低/最高价、单次调价幅度上限、心理价位尾数（.99 / .95 / 整数）。
- **安全闭环**：预览 → 二次确认 → 应用 → 快照 → 一键回滚。默认每批不超过 100 行展示，避免误操作。
- **竞品价来源**：CSV 按 SKU 导入，或 Shopify metafield `pricepilot.competitor_price`。不抓取第三方网站。

---

## 3. 快速开始（本地演示，无需 Shopify 账号）

```bash
cd pricepilot
cp .env.example .env          # 保持 DEMO_MODE=1
npm install
npm run dev
```

打开 `http://127.0.0.1:3000`，会自动进入 `/app`。演示模式内置 12 个变体和 12 条竞品价，所有改价只写内存，刷新页面后回到初始状态。

验证定价引擎：

```bash
npm test
npm run typecheck
```

> 本机沙箱提示：若 `npm run dev` 因 Vite 首次依赖重优化触发 `SAFE_DELETE_BULK_CONFIRM_REQUIRED` 而退出，改用生产模式：
> `npm run build && DEMO_MODE=1 DATABASE_URL='file:./dev.db' npm start`（`npm start` 不会自动读取 `.env`，需显式导出环境变量）。

---

## 4. 连接真实 Shopify 店铺

1. 在 [Shopify Partners](https://www.shopify.com/partners) 创建 App，拿到 API Key / API Secret。
2. 真实模式必须提供持久化 session storage：`shopify.server.ts` 已接入 `PrismaSessionStorage`，Session 表在 `prisma/schema.prisma`，首次部署前需跑 `prisma migrate deploy`。
3. 配置 `.env`（本地联调用）：

```
DEMO_MODE=0
DATABASE_URL="file:./dev.db"
SHOPIFY_API_KEY=xxx
SHOPIFY_API_SECRET=xxx
SHOPIFY_APP_URL=https://your-domain.com
SCOPES=read_products,write_products,read_inventory
```

4. 初始化数据库并启动：

```bash
npx prisma migrate deploy
npm run build
npm start
```

所需权限：`read_products`、`write_products`、`read_inventory`（读取 `inventoryItem.unitCost`）。已移除未使用的 `write_discounts`。

写回使用 Admin GraphQL `productVariantsBulkUpdate`，按 `productId` 分组、每批 50 个变体，避免大目录超时。

---

## 4b. Fly.io 部署

当前配置使用 Fly.io 默认域名 `https://pricepilot.fly.dev`，SQLite 数据存在持久化卷 `/data`（单实例）。

**注意**：`fly.toml` 的 `app = "pricepilot"` 是全局唯一名，若被占用，改成你自己的名字，并同步修改 `shopify.app.toml` 里的 `application_url` 和 3 条 `redirect_urls`。

```bash
# 1. 安装并登录 flyctl
brew install flyctl && fly auth login

# 2. 创建 app 和持久化卷（名字要和 fly.toml 一致）
fly apps create pricepilot
fly volumes create pricepilot_data --region iad --size 1

# 3. 设置密钥（不要在 fly.toml 里写明文）
fly secrets set SHOPIFY_API_KEY=xxx SHOPIFY_API_SECRET=xxx

# 4. 部署
fly deploy

# 5. 查看状态与日志
fly status && fly logs
```

部署后在 Shopify App 后台把 App URL 和回调地址改成 `https://pricepilot.fly.dev`（与 `shopify.app.toml` 一致），并用 `shopify app deploy` 推送 webhook 配置。

**强制 webhook 已配置**：`shopify.app.toml` 订阅了 `app/uninstalled` 与三个 GDPR compliance topics；`webhooks.app.uninstalled.tsx` 和 `webhooks.compliance.tsx` 都用 `authenticate.webhook(request)` 校验 HMAC（无效签名自动返回 401）。

**隐私政策**：公开路由 `/privacy` 已实现，部署后地址为 `https://pricepilot.fly.dev/privacy`。在 Shopify App Store listing 的 Privacy policy URL 字段填这个地址。页面明确说明本应用只读商品/库存/成本、不接触客户数据（Level 0）。

**限流重试**：`applyDecisions` 会解析 GraphQL 响应的 `extensions.cost.throttleStatus`，命中 `THROTTLED` 时按恢复速率退避重试（最多 5 次，单次最多等 5 秒）；网络异常/5xx 也会做有限次退避。

**扩容路径**：当前 SQLite + 单实例适合中小目录。若要多实例或大目录，需切 PostgreSQL（改 `datasource provider`、`DATABASE_URL`，移除 volume 挂载）。

---

## 5. 规则配置字段

```json
{
  "id": "rule-inventory-clearance",
  "name": "库存清仓（库存 ≤ 50）",
  "strategy": "INVENTORY",
  "enabled": true,
  "priority": 10,
  "conditions": {
    "inventoryMax": 50,
    "inventoryMin": null,
    "marginMax": null,
    "competitorGapPct": null,
    "skus": [],
    "tags": ["audio"]
  },
  "settings": {
    "action": "ADJUST_PRICE",
    "value": -20,
    "matchOffsetPct": null,
    "floorMarginPct": 8,
    "floorPrice": null,
    "ceilingPrice": null,
    "rounding": "PSYCHOLOGICAL_99",
    "compareAtMode": "BEFORE_PRICE"
  }
}
```

| 字段 | 说明 |
|---|---|
| `strategy` | `INVENTORY` / `MARGIN` / `COMPETITOR`，仅用于展示分类 |
| `priority` | 数字越小越优先；护栏参数里可切换为取最低/最高目标价 |
| `conditions.inventoryMax/Min` | 库存阈值 |
| `conditions.marginMax/Min` | 当前毛利率阈值，0–1 |
| `conditions.competitorGapPct` | 与竞品价的差异百分比阈值 |
| `conditions.skus/tags/collections` | 限定范围，留空表示不限 |
| `settings.action` | `ADJUST_PRICE` / `SET_PRICE` / `ACHIEVE_MARGIN` / `MATCH_COMPETITOR` / `SET_DISCOUNT` |
| `settings.value` | 百分比、目标价或目标毛利率（按 action 解释） |
| `settings.matchOffsetPct` | 相对竞品价偏移，如 `-3` 表示低 3% |
| `settings.floorMarginPct` | 硬底线毛利率（百分数） |
| `settings.rounding` | `NONE` / `PSYCHOLOGICAL_99` / `PSYCHOLOGICAL_95` / `WHOLE` |
| `settings.compareAtMode` | `KEEP` / `BEFORE_PRICE` / `NONE` |

---

## 6. 合规与上线前待办

- **EU Omnibus**：划线价必须是前 30 天真实最低成交价（土耳其 10 天）。本插件只负责把原价写入 compare-at price，商家需自行确认该价格真实有效。
- **价格下限**：任何规则都应设置 `floorMarginPct`，避免竞品标错价引发价格战。
- **灰度**：先选 20–50 个变体预览并核对毛利率，再扩大到全站。
- **Webhook**：`webhooks.app.uninstalled.tsx` 目前只返回 200。上线前需接入 `shopify.webhooks.process` 校验 HMAC，再删除该店铺数据。
- **数据库**：演示用 SQLite，生产建议切 PostgreSQL；历史任务表会随批次增长。
- **自动折扣 API**：当前折扣通过 compare-at price 展示。若要创建真正的 Shopify 自动折扣，需额外实现 Discount Function extension。

---

## 7. 目录结构

```
pricepilot/
├── app/
│   ├── root.tsx                       # Polaris 外壳 + 演示模式提示
│   ├── routes/
│   │   ├── _index.tsx                 # 重定向到 /app
│   │   ├── app.tsx                    # 后台布局与导航
│   │   ├── app._index.tsx             # 规则配置 / 护栏 / 生成预览
│   │   ├── app.preview.$jobId.tsx     # 预览结果 / 应用 / 回滚
│   │   ├── app.competitors.tsx        # 竞品价 CSV 导入
│   │   ├── app.history.tsx            # 变更历史
│   │   ├── auth.$.tsx                 # Shopify OAuth
│   │   └── webhooks.app.uninstalled.tsx
│   └── services/
│       ├── pricing-engine.ts          # 纯函数定价引擎（可独立测试）
│       ├── demo-data.ts               # 演示商品与竞品价
│       ├── repository.server.ts       # Demo 内存 / Prisma 存储
│       ├── shopify.server.ts          # Admin GraphQL 读写
│       ├── jobs.server.ts             # 预览 / 应用 / 回滚编排
│       └── csv.ts                     # 竞品价 CSV 解析
├── prisma/schema.prisma
├── tests/pricing-engine.test.ts
└── shopify.app.toml
```
