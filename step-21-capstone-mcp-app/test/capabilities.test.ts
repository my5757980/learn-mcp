import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INTRODUCTION } from "../src/introduction";
import { TOOL_SCOPES } from "../src/security/scopes";
import { SERVER_VERSION } from "../src/version";
import { connectClient } from "./helpers/mcp-client";
import { type Shop, newShop } from "./helpers/shop";
import { workerWith } from "./helpers/worker-with";

// What the server says about itself when a client connects, the same to everybody: no tool appears or disappears with
// a role, so a person sees what a manager could do, and the tool itself says no.

const TOOLS = [
  "add_product",
  "add_supplier",
  "approve_purchase_order",
  "cancel_purchase_order",
  "create_purchase_order",
  "get_company",
  "get_import_status",
  "get_product",
  "get_supplier",
  "import_from_csv",
  "invite_member",
  "list_company_members",
  "list_purchase_orders",
  "list_stock_movements",
  "list_suppliers",
  "mark_order_sent",
  "open_reorder_form",
  "receive_delivery",
  "record_stock_count",
  "record_stock_movements",
  "remove_member",
  "set_supplier_prices",
  "show_inventory_dashboard",
  "show_purchase_order",
  "show_stock",
  "update_company_playbook",
  "update_company_settings",
  "update_product",
  "update_supplier",
];

let shop: Shop;
const clients: Client[] = [];
beforeAll(async () => {
  shop = await newShop({ filled: false });
});
afterAll(async () => {
  for (const client of clients) await client.close();
});

async function connected(...args: Parameters<typeof connectClient>): Promise<Client> {
  const client = await connectClient(...args);
  clients.push(client);
  return client;
}

describe.each(["modern", "legacy"] as const)("a %s client", (era) => {
  it("finds the server's name and version, and an introduction that says what it is for and where to begin", async () => {
    const client = await connected(era, { token: shop.staff.token });
    expect(client.getNegotiatedProtocolVersion()).toBe(era === "modern" ? "2026-07-28" : "2025-11-25");
    expect(client.getServerVersion()).toMatchObject({ name: "learn-mcp-step-21", version: SERVER_VERSION });
    expect(client.getInstructions()).toBe(INTRODUCTION);
    // The start of it is all that some clients show the model.
    expect(INTRODUCTION.startsWith("Stockroom Inventory keeps one company's stock, suppliers and purchase orders.")).toBe(true);
    expect(INTRODUCTION).toContain("get_company");
    expect(INTRODUCTION.length).toBeLessThanOrEqual(512);
  });

  it("finds the same tools as a manager and as staff", async () => {
    for (const person of [shop.manager, shop.staff]) {
      const { tools } = await (await connected(era, { token: person.token })).listTools();
      expect(tools.map((tool) => tool.name).toSorted()).toEqual(TOOLS);
    }
    expect(Object.keys(TOOL_SCOPES).toSorted()).toEqual(TOOLS);
  });

  it("is promised nothing that the server doesn't have: no prompts, and no news about changed lists", async () => {
    const capabilities = (await connected(era, { token: shop.staff.token })).getServerCapabilities();
    expect(capabilities?.prompts).toBeUndefined();
    expect(capabilities?.tools?.listChanged ?? false).toBe(false);
    expect(capabilities?.resources?.listChanged ?? false).toBe(false);
    expect(capabilities?.resources?.subscribe ?? false).toBe(false);
  });

  it("is told about the skills, which an app without them leaves alone", async () => {
    const capabilities = (await connected(era, { token: shop.staff.token })).getServerCapabilities();
    expect(capabilities?.extensions?.["io.modelcontextprotocol/skills"]).toEqual({});
  });
});

describe("a client that asks for news about changed lists", () => {
  it("is told that there will be none", async () => {
    // Through one fetch handler, because the runtime's own entry cancels a stream that a test leaves open.
    const client = await connected("modern", { token: shop.staff.token, send: workerWith({}) });
    const subscription = await client.listen({ toolsListChanged: true, resourcesListChanged: true });
    try {
      expect(subscription.honoredFilter.toolsListChanged ?? false).toBe(false);
      expect(subscription.honoredFilter.resourcesListChanged ?? false).toBe(false);
    } finally {
      await subscription.close();
    }
  });
});
