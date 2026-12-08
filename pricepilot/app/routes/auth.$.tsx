import { redirect } from "@remix-run/node";
import { isDemoMode } from "~/services/repository.server";
import { handleAuthRequest } from "~/services/shopify.server";

export const loader = ({ request }: { request: Request }) => {
  if (isDemoMode()) return redirect("/app");
  return handleAuthRequest(request);
};
