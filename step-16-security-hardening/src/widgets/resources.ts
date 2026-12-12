import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { SCREENS } from "./bundles.generated";

// The screens (FR-004, FR-020; research R3, contracts/mcp-tools.md "UI resources"); step 14 adds the
// TaskStatus screen (specs/step-14-tasks/contracts/report-tools.md). Each is
// one HTML file, built by `npm run build:widgets` and served exactly as built, the same to every
// company and every person. A screen holds no data: it gets it from tool calls through the host,
// and each call checks the caller's company again (research R6). No CSP domains are declared, so
// the host's default sandbox applies and a screen can reach nothing on the network.

type ScreenName = keyof typeof SCREENS;

const DETAILS: Record<ScreenName, { title: string; description: string }> = {
  "orders-table": {
    title: "Orders table",
    description: "Shows list_orders' orders in a table, newest first, with a button that loads more.",
  },
  "sales-chart": {
    title: "Sales chart",
    description: "Shows get_sales_summary's totals as a bar chart, with the same numbers in a table.",
  },
  "order-form": {
    title: "Order form",
    description: "A form that records an order with create_order, from open_order_form's customers and products.",
  },
  "task-status": {
    title: "Report status",
    description:
      "Shows a sales report's progress while it is built, asking get_report_status every 3 seconds, then the report: " +
      "its totals, each month, and the top products and customers.",
  },
};

/** Serves the screens as ui:// resources, each at its build's address. */
export function registerScreens(server: McpServer): void {
  for (const name of Object.keys(SCREENS) as ScreenName[]) {
    const { uri, html } = SCREENS[name];
    registerAppResource(server, name, uri, { ...DETAILS[name], mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
    }));
  }
}
