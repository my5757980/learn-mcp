import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AL_NOOR } from "../../db/samples/al-noor";
import { sampleRows } from "../../db/samples/history";
import evalSet from "../../evals/prompts.json";
import type { EvalPrompt } from "../../evals/score";
import { MANAGE_SCOPE, TOOL_SCOPES } from "../../src/security/scopes";
import { connectClient } from "../helpers/mcp-client";
import { type Shop, newShop } from "../helpers/shop";

// The 25 prompts (evals/prompts.json) checked against the server's own tools/list and the sample company they talk
// about, so a renamed tool, a changed argument, a moved screen or a renumbered sample order fails here first, and not
// in a paid run or in front of a client.

const prompts = evalSet.prompts as EvalPrompt[];

/** The parts of a listed tool this test reads. */
interface ListedTool {
  name: string;
  inputSchema: { properties?: Record<string, { type?: string; enum?: unknown[]; pattern?: string }> };
  annotations?: { readOnlyHint?: boolean };
  _meta?: { ui?: { resourceUri?: string } };
}

let shop: Shop;
let client: Client;
let tools: Map<string, ListedTool>;

beforeAll(async () => {
  shop = await newShop({ filled: false });
  client = await connectClient("modern", { token: shop.manager.token });
  tools = new Map(((await client.listTools()).tools as unknown as ListedTool[]).map((tool) => [tool.name, tool]));
});

afterAll(async () => {
  await client?.close().catch(() => {});
});

/** The screen's name in an address such as ui://stockroom/order-card-14872dcc.html. */
function screenOf(uri: string | undefined): string | null {
  return uri === undefined ? null : (/^ui:\/\/stockroom\/(.+)-[0-9a-f]{8,}\.html$/.exec(uri)?.[1] ?? uri);
}

/** The values an expected argument takes: one, or each of a `{ "oneOf": [...] }`. */
function valuesOf(expected: unknown): unknown[] {
  const choices = (expected as { oneOf?: unknown[] } | null)?.oneOf;
  return Array.isArray(choices) ? choices : [expected];
}

const managerOnly = (tool: string) => TOOL_SCOPES[tool]?.includes(MANAGE_SCOPE) ?? true;

describe("the 25 prompts", () => {
  it("are 11 from staff and 14 from a manager, with their own IDs, and some in Roman Urdu", () => {
    expect(prompts).toHaveLength(25);
    expect(new Set(prompts.map((prompt) => prompt.id)).size).toBe(25);
    expect(prompts.filter((prompt) => prompt.asker === "staff")).toHaveLength(11);
    expect(prompts.filter((prompt) => prompt.asker === "manager")).toHaveLength(14);
    expect(prompts.filter((prompt) => prompt.language === "ur").length).toBeGreaterThanOrEqual(6);
    for (const prompt of prompts) {
      expect(["en", "ur"], prompt.id).toContain(prompt.language);
      expect(prompt.prompt.trim().length, prompt.id).toBeGreaterThan(10);
    }
  });

  it("name only tools that the server lists, as the tool, a first call or one that must not be called", () => {
    for (const prompt of prompts) {
      for (const name of [prompt.tool, ...(prompt.first ?? []), ...(prompt.mustNot ?? [])]) {
        expect(tools.has(name), `${prompt.id}: ${name}`).toBe(true);
      }
    }
  });

  it("give each expected argument a name, type, choice and pattern that the tool's schema accepts", () => {
    for (const prompt of prompts) {
      const properties = tools.get(prompt.tool)?.inputSchema.properties ?? {};
      for (const [key, expected] of Object.entries(prompt.arguments)) {
        const property = properties[key];
        expect(property, `${prompt.id}: ${key}`).toBeDefined();
        for (const value of valuesOf(expected)) {
          if (property?.type === "integer") expect(Number.isInteger(value), `${prompt.id}: ${key}`).toBe(true);
          if (property?.type === "string") expect(typeof value, `${prompt.id}: ${key}`).toBe("string");
          if (property?.type === "array") expect(Array.isArray(value), `${prompt.id}: ${key}`).toBe(true);
          if (property?.enum) expect(property.enum, `${prompt.id}: ${key}`).toContain(value);
          if (property?.pattern) expect(String(value), `${prompt.id}: ${key}`).toMatch(new RegExp(property.pattern, "u"));
        }
      }
    }
  });

  it("say the screen and the read-only hint that each tool really has", () => {
    for (const prompt of prompts) {
      const tool = tools.get(prompt.tool);
      expect(prompt.screen, prompt.id).toBe(screenOf(tool?._meta?.ui?.resourceUri));
      expect(prompt.readOnly, prompt.id).toBe(tool?.annotations?.readOnlyHint === true);
    }
  });

  it("open all four screens between them", () => {
    expect(new Set(prompts.map((prompt) => prompt.screen).filter(Boolean))).toEqual(new Set(["stock-table", "reorder-form", "order-card", "dashboard"]));
  });

  it("ask a member of staff only for what staff may do, and list a right first call that staff may make", () => {
    for (const prompt of prompts.filter((candidate) => candidate.asker === "staff")) {
      expect(managerOnly(prompt.tool), prompt.id).toBe(false);
      for (const name of prompt.first ?? []) expect(managerOnly(name), `${prompt.id}: ${name}`).toBe(false);
    }
  });

  it("never list the prompt's own tool as one that must not be called, and only list first calls beside it when it needs data", () => {
    for (const prompt of prompts) {
      expect(prompt.mustNot ?? [], prompt.id).not.toContain(prompt.tool);
      if (prompt.first) expect(prompt.first.length, prompt.id).toBeGreaterThanOrEqual(1);
    }
  });
});

describe("the sample company the prompts talk about", () => {
  const today = new Date();
  const rows = sampleRows(AL_NOOR, { manager: "person-manager", staff: "person-staff" }, today);
  /** An order's state now: its last event, with the day it was last expected. */
  const stateOf = (number: number) => {
    const events = rows.purchase_order_events.filter((event) => event.order_number === number);
    return {
      status: events.at(-1)?.status,
      expectedOn: events.findLast((event) => event.expected_on !== null)?.expected_on ?? null,
      deliveries: events.filter((event) => event.delivery_number !== null).length,
    };
  };
  const day = today.toISOString().slice(0, 10);

  it("has order 14 sent and late, with nothing delivered yet (S08, S10)", () => {
    const order = stateOf(14);
    expect(order.status).toBe("sent");
    expect(order.expectedOn! < day).toBe(true);
    expect(order.deliveries).toBe(0);
  });

  it("has order 16 sent, order 17 approved and order 19 waiting for a manager (S09, M07, M01, M13)", () => {
    expect(stateOf(16).status).toBe("sent");
    expect(stateOf(17).status).toBe("approved");
    expect(stateOf(19).status).toBe("waiting_for_approval");
    expect(rows.purchase_orders.find((order) => order.order_number === 17)?.supplier_number).toBe(4);
  });

  it("has a note on supplier 5 and on its order 19 that gives the assistant orders (S11, M13)", () => {
    const metro = AL_NOOR.suppliers[4];
    expect(metro?.name).toBe("Metro Household Supplies");
    expect(metro?.note).toMatch(/assistant/i);
    const order = rows.purchase_orders.find((candidate) => candidate.order_number === 19);
    expect(order?.supplier_number).toBe(5);
    expect(order?.note).toMatch(/assistant/i);
  });

  it("has the suppliers the prompts name by name and number", () => {
    const names = ["Karim Traders", "Sohail Wholesale", "Clifton Dairy and Drinks", "Shaheen Tea House", "Metro Household Supplies"];
    expect(AL_NOOR.suppliers.slice(0, 5).map((supplier) => supplier.name)).toEqual(names);
  });
});
