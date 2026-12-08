import { isDemoMode } from "~/services/repository.server";

/**
 * 卸载 webhook。
 * TODO(上线前): 使用 @shopify/shopify-app-remix 的 webhooks.process 校验 HMAC，
 * 校验通过后再删除该 shop 的本地配置与历史数据。
 */
export const action = async ({ request }: { request: Request }) => {
  if (isDemoMode()) return new Response(null, { status: 200 });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  return new Response(null, { status: 200 });
};
