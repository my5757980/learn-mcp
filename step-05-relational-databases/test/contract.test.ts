import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMPARABLE } from "../src/sales/compare";
import { MONTH_PATTERN } from "../src/sales/periods";
import { QUESTIONS } from "../src/sales/questions";
import { type Era, connectClient } from "./helpers/mcp-client";

// Checks the published contracts against what a real client receives:
// - the tools, from tools/list: the sales tools as specs/step-05-relational-databases/contracts/
//   mcp-tools.md gives them (added in tasks T044 and T051), and list_company_members, unchanged
//   from step 04 (test/roles.test.ts checks its behavior). The model chooses and fills in tools
//   from these names, titles, descriptions and JSON Schemas alone, so if the code drifts from the
//   contract, every client sees different tools than the spec promises.
// - the server capabilities: tools only, since step 05 has no resources or prompts (plan.md, G5).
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
type ObjectSchema = {
  type?: string;
  properties?: Record<string, Property>;
  required?: string[];
  additionalProperties?: unknown;
};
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

describe("tools/list matches the contract", () => {
  it("lists exactly this step's tools", () => {
    // No step 01 demo tools, no step 02 to 04 note tools, and never the deliberately bad "add".
    expect(tools.map((listed) => listed.name).sort()).toEqual([
      "answer_business_question",
      "compare_designs",
      "describe_schema",
      "list_company_members",
    ]);
  });

  it("describes every input field, so the model knows what to put in it", () => {
    for (const listed of tools) {
      for (const [property, schema] of Object.entries(input(listed.name).properties ?? {})) {
        expect(schema.description, `${listed.name}.${property}`).toMatch(/\S/);
      }
    }
  });
});

/** The annotations every sales tool carries (contracts/mcp-tools.md). */
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

/** True when a string field can only hold values the server lists or patterns, never free text. */
const closed = (property: Property) => property.type !== "string" || property.enum !== undefined || property.pattern !== undefined;

describe("answer_business_question matches the contract", () => {
  it("has the contract's description and read-only annotations", () => {
    const listed = tool("answer_business_question");
    expect(listed.description).toBe(
      "Answers one of ten fixed business questions about this company's sales, from the normalized tables: " +
        "monthly_revenue, top_products, best_customers, revenue_by_category, revenue_by_city, average_order_value, " +
        "repeat_customers, largest_orders, unsold_products, price_paid_vs_catalog. Pick the closest question. You can " +
        "narrow it with from_month and to_month (YYYY-MM, both included) and, for rankings, limit (1 to 20). The " +
        "answer states the period it covers. It never runs a query you write, so if no question fits, say so.",
    );
    expect(listed.annotations).toMatchObject(READ_ONLY);
  });

  it("takes a question from the ten, two months and a limit, and no free text", () => {
    const schema = input("answer_business_question");
    expect(sorted(Object.keys(schema.properties ?? {}))).toEqual(["from_month", "limit", "question", "to_month"]);
    expect(schema.required).toEqual(["question"]);
    expect(schema.additionalProperties).toBe(false);
    expect(field("answer_business_question", "question").enum).toEqual([...QUESTIONS]);
    for (const month of ["from_month", "to_month"]) {
      expect(field("answer_business_question", month).pattern).toBe(MONTH_PATTERN.source);
    }
    expect(field("answer_business_question", "limit")).toMatchObject({ type: "integer", minimum: 1, maximum: 20 });
    for (const property of Object.values(schema.properties ?? {})) expect(closed(property)).toBe(true);
  });

  it("publishes its output schema", () => {
    const output = tool("answer_business_question").outputSchema as ObjectSchema | undefined;
    expect(sorted(output?.required)).toEqual(["columns", "currency", "period", "question", "rows", "title"]);
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(
      ["columns", "currency", "message", "period", "question", "rows", "summary", "title"],
    );
  });
});

describe("describe_schema matches the contract", () => {
  it("has the contract's description and read-only annotations", () => {
    const listed = tool("describe_schema");
    expect(listed.description).toBe(
      "Describes this company's sales database: every table (the five business tables, customers, categories, " +
        "products, orders and order_items, and in the staging schema the original spreadsheet, its " +
        "first-normal-form copy and the log of conflicting values the migrations resolved); each table's columns, " +
        "primary key, foreign keys and rules; how many rows the company has " +
        "in each table; and the dates of its first and last order. Use it when someone asks how the sales data is " +
        "organized, or what a table or column means. Use it also to learn which months have data before answering " +
        'about "last month".',
    );
    expect(listed.annotations).toMatchObject(READ_ONLY);
  });

  it("takes no arguments at all", () => {
    const schema = input("describe_schema");
    expect(Object.keys(schema.properties ?? {})).toEqual([]);
    expect(schema.additionalProperties).toBe(false);
  });

  it("publishes its output schema", () => {
    const output = tool("describe_schema").outputSchema as ObjectSchema | undefined;
    expect(sorted(output?.required)).toEqual(["company_first_order", "company_last_order", "tables"]);
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(["company_first_order", "company_last_order", "tables"]);
  });
});

describe("compare_designs matches the contract", () => {
  it("has the contract's description and read-only annotations", () => {
    const listed = tool("compare_designs");
    expect(listed.description).toBe(
      "Runs one question on the original flat spreadsheet (staging.flat_sales) and on the normalized tables. It " +
        "shows where the two answers differ, and which anomaly causes each difference: a customer with two cities, a " +
        "product spelled two ways or under two categories, or cells that hold several products. It supports " +
        "monthly_revenue, top_products, best_customers, revenue_by_category, revenue_by_city and unsold_products. Use " +
        "it when someone asks why the old spreadsheet gave different numbers, or why normalization matters.",
    );
    expect(listed.annotations).toMatchObject(READ_ONLY);
  });

  it("takes a question from the six and two months, and no free text", () => {
    const schema = input("compare_designs");
    expect(sorted(Object.keys(schema.properties ?? {}))).toEqual(["from_month", "question", "to_month"]);
    expect(schema.required).toEqual(["question"]);
    expect(schema.additionalProperties).toBe(false);
    expect(field("compare_designs", "question").enum).toEqual([...COMPARABLE]);
    for (const month of ["from_month", "to_month"]) expect(field("compare_designs", month).pattern).toBe(MONTH_PATTERN.source);
    for (const property of Object.values(schema.properties ?? {})) expect(closed(property)).toBe(true);
  });

  it("publishes its output schema", () => {
    const output = tool("compare_designs").outputSchema as ObjectSchema | undefined;
    const required = ["anomalies", "currency", "differences", "explanation", "flat", "normalized", "period", "question"];
    expect(sorted(output?.required)).toEqual(required);
    // message is optional: it appears only when a list is cut short.
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(sorted([...required, "message"]));
  });
});

describe("no tool takes query text, a company or a user (SC-007)", () => {
  it("accepts only a question name, the two months and limit, each closed", () => {
    // list_company_members, unchanged from step 04, takes only cursor: a page marker the server
    // issued, at most 200 characters, that the server checks before reading anything.
    const allowed: Record<string, string[]> = { list_company_members: ["cursor"] };
    for (const listed of tools) {
      for (const [name, property] of Object.entries(listed.inputSchema.properties ?? {})) {
        expect(allowed[listed.name] ?? ["from_month", "limit", "question", "to_month"], `${listed.name}.${name}`).toContain(name);
        if (name === "cursor") expect((property as Property).maxLength).toBeLessThanOrEqual(200);
        else expect(closed(property as Property), `${listed.name}.${name}`).toBe(true);
      }
    }
  });

  it("names no property after SQL, a company or a user", () => {
    for (const listed of tools) {
      for (const name of Object.keys(listed.inputSchema.properties ?? {})) {
        expect(name, listed.name).not.toMatch(/sql|query|org|company|tenant|user/i);
      }
    }
  });

  it("sets all four annotations on every tool", () => {
    for (const listed of tools) {
      for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"] as const) {
        expect(typeof listed.annotations?.[hint], `${listed.name} ${hint}`).toBe("boolean");
      }
    }
  });
});

describe("server capabilities match the contract", () => {
  // A client only opens a listening stream for a list the server says can change, and the server
  // only honors a listen request for what it declared. So the server declares exactly what it
  // delivers: tools, fixed when it starts.
  it.each(["modern", "legacy"] as const satisfies readonly Era[])(
    "declares tools only, with no list-changed announcements (%s era)",
    async (era) => {
      const eraClient = await connectClient(era);
      try {
        const capabilities = eraClient.getServerCapabilities();
        expect(capabilities?.tools?.listChanged).toBe(false);
        expect(capabilities?.prompts).toBeUndefined();
        expect(capabilities?.resources).toBeUndefined();
      } finally {
        await eraClient.close();
      }
    },
  );
});
