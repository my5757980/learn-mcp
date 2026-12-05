import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Era, connectClient } from "./helpers/mcp-client";

// Checks the published contracts against what a real client receives:
// - the tools, unchanged from step 02 (specs/step-02-tool-design/contracts/mcp-tools.md), from
//   tools/list. The model chooses and fills in tools from these names, titles, descriptions and
//   JSON Schemas alone, so if the code drifts from the contract, every client sees different tools
//   than the spec promises.
// - the server capabilities, step 03's with one change in step 04: the resource list no longer
//   announces changes (specs/step-04-auth/contracts/http-and-mcp.md, section 6; research R16).
//
// Every client here connects with the default test person's token (test/helpers/seed.ts).

/** The parts of a JSON Schema property this test reads. */
type Property = {
  type?: string;
  description?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  enum?: unknown[];
  default?: unknown;
  format?: string;
  pattern?: string;
};
type ObjectSchema = { type?: string; properties?: Record<string, Property>; required?: string[] };
type ListedTool = Awaited<ReturnType<Client["listTools"]>>["tools"][number];

let client: Client;
let tools: ListedTool[];

beforeAll(async () => {
  client = await connectClient();
  ({ tools } = await client.listTools());
});

afterAll(async () => {
  await client.close();
});

function tool(name: string): ListedTool {
  const found = tools.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`${name} is not listed`);
  return found;
}

/** The tool's input JSON Schema, read through the small type above. */
function input(name: string): ObjectSchema {
  return tool(name).inputSchema as ObjectSchema;
}

/** One input property, which must exist. */
function field(name: string, property: string): Property {
  const found = input(name).properties?.[property];
  if (found === undefined) throw new Error(`${name} has no input field ${property}`);
  return found;
}

const sorted = (values: string[] | undefined): string[] => [...(values ?? [])].sort();

const NOTE_ID_PATTERN = "^note_[0-9a-z]{16}$";

describe("tools/list matches the contract", () => {
  it("lists exactly the four notes tools and list_company_members", () => {
    // No step 01 demo tools (greet, get_time) and never the deliberately bad "add". Step 04 adds
    // one tool (contract section 6); test/roles.test.ts checks its own contract.
    expect(tools.map((listed) => listed.name).sort()).toEqual([
      "create_note",
      "delete_note",
      "get_note",
      "list_company_members",
      "list_notes",
    ]);
  });

  it.each([
    ["create_note", "Save account note", { readOnlyHint: false, destructiveHint: false, idempotentHint: false }],
    ["list_notes", "List account notes", { readOnlyHint: true, destructiveHint: false, idempotentHint: true }],
    ["get_note", "Show account note", { readOnlyHint: true, destructiveHint: false, idempotentHint: true }],
    ["delete_note", "Delete account note", { readOnlyHint: false, destructiveHint: true, idempotentHint: true }],
  ] as const)("%s has the contract title, annotations and an output schema", (name, title, hints) => {
    const listed = tool(name);
    expect(listed.title).toBe(title);
    expect(listed.annotations).toEqual({ title, ...hints, openWorldHint: false });
    expect(listed.outputSchema?.type).toBe("object");
  });

  it.each([
    ["create_note", "Save a note about a customer account: a call, meeting, email or visit"],
    ["list_notes", "List saved customer account notes, newest first, for one account or all accounts."],
    ["get_note", "Show one saved customer account note in full, by its ID."],
    ["delete_note", "Delete one saved customer account note, by its ID. This cannot be undone."],
  ])("%s's description starts with the contract's opening words", (name, opening) => {
    expect(tool(name).description?.startsWith(opening)).toBe(true);
  });

  it("describes every input field, so the model knows what to put in it", () => {
    for (const listed of tools) {
      for (const [property, schema] of Object.entries(input(listed.name).properties ?? {})) {
        expect(schema.description, `${listed.name}.${property}`).toMatch(/\S/);
      }
    }
  });
});

describe("input schemas match the contract", () => {
  it("requires only account and text for create_note, and only id to show or delete a note", () => {
    expect(sorted(input("create_note").required)).toEqual(["account", "text"]);
    // A field with a default (kind, limit) is optional to the caller (research R10).
    expect(sorted(input("list_notes").required)).toEqual([]);
    expect(sorted(input("get_note").required)).toEqual(["id"]);
    expect(sorted(input("delete_note").required)).toEqual(["id"]);
  });

  it("limits create_note's account and text, and lists the kinds with default other", () => {
    expect(field("create_note", "account")).toMatchObject({ type: "string", minLength: 1, maxLength: 100 });
    expect(field("create_note", "text")).toMatchObject({ type: "string", minLength: 1, maxLength: 2000 });
    expect(field("create_note", "kind")).toMatchObject({
      enum: ["call", "meeting", "email", "visit", "other"],
      default: "other",
    });
    expect(field("create_note", "followUpDate")).toMatchObject({ type: "string", format: "date" });
  });

  it("gives list_notes an optional account, a limit from 1 to 50 (default 20) and a note-ID cursor", () => {
    expect(field("list_notes", "account")).toMatchObject({ type: "string", minLength: 1, maxLength: 100 });
    expect(field("list_notes", "limit")).toMatchObject({ type: "integer", minimum: 1, maximum: 50, default: 20 });
    expect(field("list_notes", "cursor")).toMatchObject({ type: "string", pattern: NOTE_ID_PATTERN });
  });

  it("takes only a note ID, in the note-ID form, for get_note and delete_note", () => {
    for (const name of ["get_note", "delete_note"]) {
      expect(Object.keys(input(name).properties ?? {})).toEqual(["id"]);
      expect(field(name, "id")).toMatchObject({ type: "string", pattern: NOTE_ID_PATTERN });
    }
  });
});

describe("output schemas match the contract", () => {
  it("returns the full note from create_note and get_note", () => {
    for (const name of ["create_note", "get_note"]) {
      const output = tool(name).outputSchema as ObjectSchema;
      expect(Object.keys(output.properties ?? {}).sort()).toEqual(
        ["account", "createdAt", "followUpDate", "id", "kind", "text"],
      );
      expect(sorted(output.required)).toEqual(["account", "createdAt", "id", "kind", "text"]);
    }
  });

  it("returns a page of previews from list_notes and a receipt from delete_note", () => {
    const list = tool("list_notes").outputSchema as ObjectSchema;
    expect(sorted(list.required)).toEqual(["count", "hasMore", "notes"]);
    expect(Object.keys(list.properties ?? {})).toContain("nextCursor");
    const removed = tool("delete_note").outputSchema as ObjectSchema;
    expect(sorted(removed.required)).toEqual(["deleted"]);
  });
});

describe("server capabilities match the contract", () => {
  // A client only opens a listening stream for a list the server says can change, and the server
  // only honors a listen request for what it declared. So the server declares exactly what it
  // delivers. The tool and prompt lists are fixed when the server starts. The resource list does
  // change, but its hint would reach listeners from every company, so it is no longer announced:
  // clients see changes the next time they list.
  it.each(["modern", "legacy"] as const satisfies readonly Era[])(
    "declares that no list announces changes (%s era)",
    async (era) => {
      const eraClient = await connectClient(era);
      try {
        const capabilities = eraClient.getServerCapabilities();
        expect(capabilities?.tools?.listChanged).toBe(false);
        expect(capabilities?.prompts?.listChanged).toBe(false);
        expect(capabilities?.resources?.listChanged).toBe(false);
      } finally {
        await eraClient.close();
      }
    },
  );
});
