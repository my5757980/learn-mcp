import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { plansPageUrl } from "../billing/links";
import { SCREENS } from "./bundles.generated";

// The screens (FR-004, FR-020; research R3, contracts/mcp-tools.md "UI resources"); step 14 adds the
// TaskStatus screen (specs/step-14-tasks/contracts/report-tools.md), step 19 the dashboard
// (specs/step-19-generative-ui-dashboard/plan.md), and step 20 the plan and usage screen. Each is
// one HTML file, built by `npm run build:widgets` and served exactly as built, the same to every
// company and every person. A screen holds no data: it gets it from tool calls through the host,
// and each call checks the caller's company again (research R6). No CSP domains are declared, so
// the host's default sandbox applies and a screen can reach nothing on the network.

type ScreenName = keyof typeof SCREENS;

type Details = { title: string; description: string };

const DETAILS: Record<ScreenName, Details> = {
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
  dashboard: {
    title: "Sales dashboard",
    description:
      "Shows show_sales_dashboard's parts, in the order the model chose them: key figures as cards, charts with " +
      "their numbers in a table, tables, and short reports on the person's draft, latest import and the latest " +
      "sales report. The person can change the period from the screen.",
  },
  "plan-usage": {
    title: "Plan and usage",
    description:
      "Shows get_my_plan's answer: the company's plan, this month's credits as a bar, the day they start again, and " +
      "a button that opens the plans page in the browser. It takes no payment.",
  },
};

/** The same screen where plans may not be shown (src/billing/links.ts): its answer has the month alone. */
const USAGE_ALONE: Details = {
  title: "Usage this month",
  description: "Shows get_my_plan's answer: this month's credits as a bar, and the day they start again.",
};

function detailsOf(name: ScreenName): Details {
  return name === "plan-usage" && plansPageUrl(env) === null ? USAGE_ALONE : DETAILS[name];
}

/** Serves the screens as ui:// resources, each at its build's address. */
export function registerScreens(server: McpServer): void {
  for (const name of Object.keys(SCREENS) as ScreenName[]) {
    const { uri, html } = SCREENS[name];
    registerAppResource(server, name, uri, { ...detailsOf(name), mimeType: RESOURCE_MIME_TYPE }, async () => ({
      contents: [{ uri, mimeType: RESOURCE_MIME_TYPE, text: html }],
    }));
  }
}
