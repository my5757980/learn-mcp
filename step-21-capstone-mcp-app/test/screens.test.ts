import type { Client } from "@modelcontextprotocol/client";
import { RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SCREENS } from "../src/widgets/bundles.generated";
import { callOnce, connectClient } from "./helpers/mcp-client";
import { type Shop, data, newShop } from "./helpers/shop";
import { VALID_ARGUMENTS } from "./helpers/tool-arguments";

// The four screens as a client receives them: plain HTML files, the same for every company, that may reach nothing on
// the network. What they show comes from the tools' answers, which say the same in words for a client without screens.

const NAMES = ["dashboard", "order-card", "reorder-form", "stock-table"];
const MARK = " (Multan)";

let shop: Shop;
let client: Client;
let others: Client;
beforeAll(async () => {
  shop = await newShop({ name: `Al-Noor${MARK}`, mark: MARK });
  client = await connectClient("modern", { token: shop.staff.token });
  others = await connectClient("modern", { token: (await newShop({ filled: false })).manager.token });
  data(await callOnce(client, "create_purchase_order", VALID_ARGUMENTS.create_purchase_order));
});
afterAll(async () => {
  await client.close();
  await others.close();
});

interface ScreenFile {
  uri: string;
  mimeType?: string;
  text?: string;
  _meta?: unknown;
}

async function read(from: Client, uri: string): Promise<ScreenFile> {
  const { contents } = await from.readResource({ uri });
  expect(contents).toHaveLength(1);
  return contents[0] as ScreenFile;
}

describe("the screens", () => {
  it("are listed as MCP Apps resources, and nothing else is", async () => {
    const { resources } = await client.listResources();
    expect(resources.map((resource) => resource.name).toSorted()).toEqual(NAMES);
    for (const { name, uri, mimeType, description } of resources) {
      // The address changes with the file, so a client never shows an old one from its cache.
      expect(uri).toMatch(new RegExp(`^ui://stockroom/${name}-[0-9a-f]{8,}\\.html$`));
      expect([mimeType, (description ?? "").length > 40]).toEqual([RESOURCE_MIME_TYPE, true]);
    }
    // The only other address a client can read is a skill's (test/skills.test.ts).
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map(({ uriTemplate }) => uriTemplate)).toEqual(["skill://stockroom-inventory/{+path}"]);
  });

  it.each(Object.entries(SCREENS))("%s is the same file for every company, with nobody's data in it", async (_name, { uri }) => {
    const [ours, theirs] = [await read(client, uri), await read(others, uri)];
    expect(ours.mimeType).toBe(RESOURCE_MIME_TYPE);
    expect(ours.text).toMatch(/^<!doctype html>/i);
    expect(theirs.text).toBe(ours.text);
    for (const word of [MARK.trim(), "Karim Traders", shop.orgId]) expect(ours.text).not.toContain(word);
    // No sites are named, so the client's own rules apply, and they allow none.
    expect(JSON.stringify(ours._meta ?? {})).not.toMatch(/csp|Domains|https?:/i);
  });

  it("are refused at any other address", async () => {
    for (const uri of ["ui://stockroom/stock-table.html", "ui://stockroom/stock-table-00000000.html", "file:///etc/passwd"]) {
      await expect(client.readResource({ uri }), uri).rejects.toThrow();
    }
  });
});

describe("an answer with a screen", () => {
  it.each(["show_stock", "open_reorder_form", "show_purchase_order", "show_inventory_dashboard"])(
    "(%s) is the same for a client that shows screens and for one that doesn't",
    async (tool) => {
      const withScreens = await connectClient("modern", {
        token: shop.staff.token,
        capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: [RESOURCE_MIME_TYPE] } } },
      });
      try {
        const [shown, told] = [await callOnce(withScreens, tool, VALID_ARGUMENTS[tool]), await callOnce(client, tool, VALID_ARGUMENTS[tool])];
        data(shown);
        expect(shown).toEqual(told);
        expect(told.text).toMatch(/\S/);
      } finally {
        await withScreens.close();
      }
    },
  );
});
