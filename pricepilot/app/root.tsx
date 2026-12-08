import type { LinksFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
} from "@remix-run/react";
import { AppProvider } from "@shopify/polaris";
import en from "@shopify/polaris/locales/en.json";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import { isDemoMode } from "~/services/repository.server";

export const links: LinksFunction = () => [{ rel: "stylesheet", href: polarisStyles }];

export async function loader() {
  return json({ demo: isDemoMode() });
}

export const meta = () => [{ title: "PricePilot · 批量改价与折扣策略" }];

export default function App() {
  const { demo } = useLoaderData<typeof loader>();
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <Meta />
        <Links />
      </head>
      <body>
        <AppProvider i18n={en}>
          {demo ? (
            <div style={{ background: "#e3f2fd", padding: "8px 16px", fontSize: 13 }}>
              <strong>本地演示模式</strong> · 使用内置样例商品，改价不会同步到任何真实店铺
            </div>
          ) : null}
          <Outlet />
        </AppProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
