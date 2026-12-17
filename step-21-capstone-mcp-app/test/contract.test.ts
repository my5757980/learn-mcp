import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCREENS } from "../src/widgets/bundles.generated";
import { saveList } from "./helpers/imports";
import { callOnce, connectClient } from "./helpers/mcp-client";
import { type Shop, closeCallers, data, ledger, newShop, refusal, rowsOf } from "./helpers/shop";
import { CHANGING, READING, VALID_ARGUMENTS } from "./helpers/tool-arguments";

// What every tool promises, checked for all of them at once, so that a new tool can't forget any of it.

type Tool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];
interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  items?: Schema;
  anyOf?: Schema[];
  additionalProperties?: unknown;
  description?: string;
}

let shop: Shop;
let client: Client;
let tools: Tool[];

beforeAll(async () => {
  shop = await newShop();
  client = await connectClient("modern", { token: shop.manager.token });
  // An order and an import, so that the tools about one have something to show.
  data(await callOnce(client, "create_purchase_order", VALID_ARGUMENTS.create_purchase_order));
  await saveList(shop.manager, "stock_count", "product,counted\nRICE,12");
  ({ tools } = await client.listTools());
});
afterAll(async () => {
  await client.close();
  await closeCallers();
});

/** Every field of a schema, at any depth. */
function fieldsOf(schema: Schema): [string, Schema][] {
  const here = Object.entries(schema.properties ?? {});
  const below = [...here.map(([, field]) => field), ...(schema.items === undefined ? [] : [schema.items]), ...(schema.anyOf ?? [])];
  return [...here, ...below.flatMap(fieldsOf)];
}

describe("every tool", () => {
  it("has arguments to test it with", () => {
    expect(Object.keys(VALID_ARGUMENTS).sort()).toEqual(tools.map((tool) => tool.name).sort());
  });

  it("says what it does, in a name, a title and a description that the model can choose by", () => {
    for (const tool of tools) {
      expect(tool.name).toMatch(/^[a-z]+(_[a-z]+)+$/);
      expect(tool.title, tool.name).toMatch(/\S/);
      expect(tool.annotations?.title, tool.name).toBe(tool.title);
      expect(tool.description!.length, tool.name).toBeGreaterThan(60);
      // Every tool's description is read again in every conversation.
      expect(tool.description!.length, tool.name).toBeLessThanOrEqual(700);
    }
    expect(new Set(tools.map((tool) => tool.title)).size).toBe(tools.length);
  });

  it("says whether it only reads, whether it can destroy something, and that it reaches nothing outside", () => {
    for (const { name, annotations } of tools) {
      expect(annotations?.readOnlyHint, name).toBe(name in READING);
      expect(typeof annotations?.destructiveHint, name).toBe("boolean");
      expect(typeof annotations?.idempotentHint, name).toBe("boolean");
      expect(annotations?.openWorldHint, name).toBe(false);
      if (annotations?.readOnlyHint) expect([annotations.destructiveHint, annotations.idempotentHint], name).toEqual([false, true]);
    }
  });

  it("takes only the arguments it names, each with a description, and none of them is a company or a person's ID", () => {
    for (const { name, inputSchema } of tools) {
      const schema = inputSchema as Schema;
      expect(schema.additionalProperties, name).toBe(false);
      for (const [field, { description }] of Object.entries(schema.properties ?? {})) {
        expect(description ?? "", `${name}.${field}`).toMatch(/\S/);
      }
      for (const [field] of fieldsOf(schema)) {
        expect(field, name).not.toMatch(/^(org|organization|tenant|company|user|person|member|account)(_?id)?$/i);
      }
    }
  });

  it("describes its answer too", () => {
    for (const { name, outputSchema } of tools) {
      expect((outputSchema as Schema | undefined)?.type, name).toBe("object");
      expect(Object.keys((outputSchema as Schema).properties ?? {}).length, name).toBeGreaterThan(0);
    }
  });

  it("opens one of the server's screens, or none", () => {
    const uris = new Set<unknown>(Object.values(SCREENS).map((screen) => screen.uri));
    const opening = tools.flatMap((tool) => {
      const uri = (tool._meta as { ui?: { resourceUri?: string } } | undefined)?.ui?.resourceUri;
      return uri === undefined ? [] : [{ tool: tool.name, uri }];
    });
    for (const { tool, uri } of opening) expect(uris, tool).toContain(uri);
    expect(opening.map(({ tool }) => tool).sort()).toEqual([
      "approve_purchase_order",
      "cancel_purchase_order",
      "create_purchase_order",
      "mark_order_sent",
      "open_reorder_form",
      "receive_delivery",
      "show_inventory_dashboard",
      "show_purchase_order",
      "show_stock",
    ]);
  });
});

describe("every call", () => {
  it.each(Object.entries(READING))("%s answers in words and in fields", async (name, args) => {
    const answer = await callOnce(client, name, args);
    data(answer);
    expect(answer.text).toMatch(/\S/);
    // An answer that a model can read at a glance: a page, not the whole company.
    expect(answer.texts.join("").length).toBeLessThan(8_000);
  });

  it.each(Object.entries(VALID_ARGUMENTS))("%s refuses one more argument, and names it", async (name, args) => {
    // What a model might add to reach another company, or to act as somebody else.
    for (const [field, value] of [["org_id", "another-shop"], ["user_id", "somebody-else"], ["role", "manager"]]) {
      if (name === "invite_member" && field === "role") continue;
      const answer = await callOnce(client, name, { ...args, [field!]: value });
      expect(refusal(answer), `${name} with ${field}`).toContain(field);
      expect(answer.structured, `${name} with ${field}`).toBeUndefined();
    }
  });

  it("with one more argument changes nothing", async () => {
    const tables = ["products", "suppliers", "supplier_prices", "purchase_orders", "purchase_order_events", "company_settings", "playbook_lines", "imports", "used_confirmations"];
    const state = async () => [await ledger(shop.orgId), ...(await Promise.all(tables.map((table) => rowsOf(shop.orgId, table))))];
    const before = await state();
    for (const [name, args] of Object.entries(CHANGING)) refusal(await callOnce(client, name, { ...args, company: "another-shop" }));
    expect(await state()).toEqual(before);
  });
});
