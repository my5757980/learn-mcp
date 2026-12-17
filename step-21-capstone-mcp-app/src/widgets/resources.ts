import { RESOURCE_MIME_TYPE, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { SCREENS } from "./bundles.generated";

// The four screens. Each is one HTML file, built by `npm run build:widgets` and served exactly as built, the same to
// every company and every person. A screen holds no data: it gets it from tool calls through the host, and each call
// checks the caller's company again. No CSP domains are declared, so the host's default sandbox applies and a screen
// can reach nothing on the network.

type ScreenName = keyof typeof SCREENS;

const DETAILS: Record<ScreenName, { title: string; description: string }> = {
  "stock-table": {
    title: "Stock table",
    description: "Shows show_stock's products with their stock, the most urgent first, and loads more.",
  },
  "reorder-form": {
    title: "Reorder form",
    description: "Shows open_reorder_form's suggestions by supplier. The person sets the quantities, and it makes each order with create_purchase_order.",
  },
  "order-card": {
    title: "Purchase order",
    description:
      "Shows one purchase order: its lines, where it stands and its history, with the WhatsApp message for the supplier, " +
      "and buttons for what the person may do next.",
  },
  dashboard: {
    title: "Inventory dashboard",
    description: "Draws show_inventory_dashboard's parts, in the order the model chose them: figures, bars with their numbers, and tables.",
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
