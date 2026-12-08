import type { MetaFunction } from "@remix-run/node";
import { Link, Outlet, useLocation } from "@remix-run/react";
import { Badge, Box, InlineStack, Page, Text } from "@shopify/polaris";

export const meta: MetaFunction = () => [{ title: "PricePilot" }];

const NAV = [
  { to: "/app", label: "规则与预览" },
  { to: "/app/competitors", label: "竞品价格" },
  { to: "/app/history", label: "变更历史" },
];

export default function AppLayout() {
  const { pathname } = useLocation();
  return (
    <Page>
      <Box paddingBlockEnd="400">
        <InlineStack gap="300" align="center" blockAlign="center">
          <Text variant="headingLg" as="h1">PricePilot</Text>
          <Badge tone="info">库存 / 毛利 / 竞品</Badge>
          <Box width="200px" />
          {NAV.map((item) => {
            const active = item.to === "/app" ? pathname === "/app" : pathname.startsWith(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  background: active ? "#303030" : "transparent",
                  color: active ? "#fff" : "#303030",
                  textDecoration: "none",
                  fontSize: 13,
                }}
              >
                {item.label}
              </Link>
            );
          })}
        </InlineStack>
      </Box>
      <Outlet />
    </Page>
  );
}
