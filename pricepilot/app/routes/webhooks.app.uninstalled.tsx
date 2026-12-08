import { PrismaClient } from "@prisma/client";
import { isDemoMode } from "~/services/repository.server";
import { authenticate } from "~/services/shopify.server";

const globalRef = globalThis as typeof globalThis & { __pricepilotPrisma?: PrismaClient };
function prisma(): PrismaClient {
  if (!globalRef.__pricepilotPrisma) globalRef.__pricepilotPrisma = new PrismaClient();
  return globalRef.__pricepilotPrisma;
}

/**
 * APP_UNINSTALLED webhook。
 * 用 authenticate.webhook 校验 HMAC：无效签名由 SDK 自动返回 401。
 * 校验通过后删除该 shop 的会话与本地业务数据。
 */
export const action = async ({ request }: { request: Request }) => {
  if (isDemoMode()) return new Response(null, { status: 200 });

  const { topic, shop, session } = await authenticate.webhook(request);
  if (topic !== "APP_UNINSTALLED") {
    throw new Response("Unhandled webhook topic", { status: 404 });
  }

  if (session) {
    await prisma().session.deleteMany({ where: { shop } });
  }
  // 清理该店铺的本地配置与历史（Shop 下的关联记录由 cascade 删除）
  await prisma().shop.deleteMany({ where: { id: shop } });

  return new Response(null, { status: 200 });
};
