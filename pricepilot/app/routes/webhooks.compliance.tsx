import { PrismaClient } from "@prisma/client";
import { isDemoMode } from "~/services/repository.server";
import { authenticate } from "~/services/shopify.server";

const globalRef = globalThis as typeof globalThis & { __pricepilotPrisma?: PrismaClient };
function prisma(): PrismaClient {
  if (!globalRef.__pricepilotPrisma) globalRef.__pricepilotPrisma = new PrismaClient();
  return globalRef.__pricepilotPrisma;
}

/**
 * 强制 GDPR compliance webhook：
 * - CUSTOMERS_DATA_REQUEST：本 App 不存储客户数据，记录请求即可
 * - CUSTOMERS_REDACT：本 App 不存储客户数据，无需删除
 * - SHOP_REDACT：店铺卸载 48 小时后触发，删除该 shop 全部数据
 *
 * HMAC 校验由 authenticate.webhook 完成，无效签名自动返回 401。
 */
export const action = async ({ request }: { request: Request }) => {
  if (isDemoMode()) return new Response(null, { status: 200 });

  const { topic, shop } = await authenticate.webhook(request);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
    case "CUSTOMERS_REDACT":
      // 本 App 只读写商品/库存/成本数据，不接触客户 PII。
      // 如未来开始存储客户数据，需在此实现查询/删除逻辑。
      console.info(`[compliance] ${topic} for ${shop}: no customer data stored`);
      break;
    case "SHOP_REDACT":
      await prisma().session.deleteMany({ where: { shop } });
      await prisma().shop.deleteMany({ where: { id: shop } });
      break;
    default:
      throw new Response("Unhandled webhook topic", { status: 404 });
  }

  return new Response(null, { status: 200 });
};
