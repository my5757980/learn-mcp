import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { COMPARABLE } from "../src/sales/compare";
import { PRODUCT_CODE_PATTERN } from "../src/sales/orders";
import { DATE_PATTERN, MONTH_PATTERN } from "../src/sales/periods";
import { QUESTIONS, SUMMARY_GROUPINGS } from "../src/sales/questions";
import { type Era, connectClient } from "./helpers/mcp-client";

// Checks the published contracts against what a real client receives:
// - the tools, from tools/list: the sales tools as specs/step-05-relational-databases/contracts/
//   mcp-tools.md gives them (added in tasks T044 and T051), and list_company_members, unchanged
//   from step 04 (test/roles.test.ts checks its behavior), and step 06's list_orders,
//   get_sales_summary and create_order, as specs/step-06-neon-production/contracts/mcp-tools.md
//   gives them. The
//   model chooses and fills in tools
//   from these names, titles, descriptions and JSON Schemas alone, so if the code drifts from the
//   contract, every client sees different tools than the spec promises.
// - the server capabilities: tools only, since steps 05 and 06 have no resources or prompts.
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
      "create_order",
      "describe_schema",
      "get_sales_summary",
      "list_company_members",
      "list_orders",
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

describe("list_orders matches the contract", () => {
  it("has the contract's description and read-only annotations", () => {
    const listed = tool("list_orders");
    expect(listed.title).toBe("List orders");
    expect(listed.description).toBe(
      "Lists this company's orders, newest first (by date, then by order number), one page at a time. Each order " +
        "shows its number, date, customer, city, number of lines and total. You can filter by a date range " +
        "(`from_date` and `to_date`, both included), by a customer number and by a product code. A product filter " +
        "keeps the orders that contain that product, and still shows each order's full total. If `has_more` is " +
        "true, call again with the same filters and `cursor` set to `next_cursor` for the next page. Never shows " +
        "email addresses.",
    );
    expect(listed.annotations).toMatchObject(READ_ONLY);
  });

  it("takes two dates, a customer, a product, a page size and a marker, all optional", () => {
    const schema = input("list_orders");
    expect(sorted(Object.keys(schema.properties ?? {}))).toEqual(
      ["cursor", "customer_id", "from_date", "page_size", "product_code", "to_date"],
    );
    expect(schema.required ?? []).toEqual([]);
    expect(schema.additionalProperties).toBe(false);
    for (const date of ["from_date", "to_date"]) expect(field("list_orders", date).pattern).toBe(DATE_PATTERN.source);
    expect(field("list_orders", "customer_id")).toMatchObject({ type: "integer", minimum: 1, maximum: 2_147_483_647 });
    expect(field("list_orders", "product_code").pattern).toBe(PRODUCT_CODE_PATTERN.source);
    expect(field("list_orders", "page_size")).toMatchObject({ type: "integer", minimum: 1, maximum: 50 });
    expect(field("list_orders", "cursor")).toMatchObject({ type: "string", maxLength: 200 });
  });

  it("publishes its output schema", () => {
    const output = tool("list_orders").outputSchema as ObjectSchema | undefined;
    const required = ["currency", "filters", "has_more", "next_cursor", "orders", "page_size"];
    expect(sorted(output?.required)).toEqual(required);
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(sorted([...required, "message"]));
  });
});

describe("get_sales_summary matches the contract", () => {
  it("has the contract's description and read-only annotations", () => {
    const listed = tool("get_sales_summary");
    expect(listed.title).toBe("Sales summary");
    expect(listed.description).toBe(
      "Totals this company's sales (revenue, orders and units) by month, by product or by customer, for an " +
        "optional range of months (`from_month` and `to_month`, `YYYY-MM`, both included). Months come in " +
        "calendar order from the start of the range; products and customers come biggest first. You get at most " +
        "`limit` groups (1 to 50, default 12), the overall total for the whole range, and how many groups were " +
        "left out. For the latest months of a long range, give a later `from_month`.",
    );
    expect(listed.annotations).toMatchObject(READ_ONLY);
  });

  it("takes a grouping, two months and a limit, and no free text", () => {
    const schema = input("get_sales_summary");
    expect(sorted(Object.keys(schema.properties ?? {}))).toEqual(["from_month", "group_by", "limit", "to_month"]);
    expect(schema.required).toEqual(["group_by"]);
    expect(schema.additionalProperties).toBe(false);
    expect(field("get_sales_summary", "group_by").enum).toEqual([...SUMMARY_GROUPINGS]);
    for (const month of ["from_month", "to_month"]) expect(field("get_sales_summary", month).pattern).toBe(MONTH_PATTERN.source);
    expect(field("get_sales_summary", "limit")).toMatchObject({ type: "integer", minimum: 1, maximum: 50 });
    for (const property of Object.values(schema.properties ?? {})) expect(closed(property)).toBe(true);
  });

  it("publishes its output schema", () => {
    const output = tool("get_sales_summary").outputSchema as ObjectSchema | undefined;
    const required = ["currency", "group_by", "groups", "groups_left_out", "period", "total"];
    expect(sorted(output?.required)).toEqual(required);
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(sorted([...required, "message"]));
  });
});

describe("create_order matches the contract", () => {
  it("has the contract's description, and annotations that say it writes but destroys nothing", () => {
    const listed = tool("create_order");
    expect(listed.title).toBe("Record an order");
    expect(listed.description).toBe(
      "Records a new order for this company: a customer number, and 1 to 20 lines of product code and quantity " +
        "(1 to 1,000, each product once). The date is today (UTC) unless you give an earlier `order_date`. Prices " +
        "come from the catalog: you can't set them. Each call creates a new order with the company's next order " +
        "number, so confirm the customer, products and quantities with the person before calling, and don't call " +
        "again to retry unless an error said nothing was saved.",
    );
    // A new order on every call: not read-only and not idempotent. Nothing that exists changes, and
    // only the company's own data is touched (FR-020, SC-014).
    expect(listed.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    });
  });

  it("takes a customer, 1 to 20 lines and a date, and no price, company or person", () => {
    const schema = input("create_order");
    expect(sorted(Object.keys(schema.properties ?? {}))).toEqual(["customer_id", "lines", "order_date"]);
    expect(sorted(schema.required)).toEqual(["customer_id", "lines"]);
    expect(schema.additionalProperties).toBe(false);
    expect(field("create_order", "customer_id")).toMatchObject({ type: "integer", minimum: 1, maximum: 2_147_483_647 });
    expect(field("create_order", "order_date").pattern).toBe(DATE_PATTERN.source);
    const lines = field("create_order", "lines") as Property & { minItems?: number; maxItems?: number; items?: ObjectSchema };
    expect(lines).toMatchObject({ type: "array", minItems: 1, maxItems: 20 });
    expect(sorted(Object.keys(lines.items?.properties ?? {}))).toEqual(["product_code", "quantity"]);
    expect(sorted(lines.items?.required)).toEqual(["product_code", "quantity"]);
    expect(lines.items?.additionalProperties).toBe(false);
    expect(lines.items?.properties?.product_code.pattern).toBe(PRODUCT_CODE_PATTERN.source);
    expect(lines.items?.properties?.quantity).toMatchObject({ type: "integer", minimum: 1, maximum: 1000 });
    for (const name of [...Object.keys(schema.properties ?? {}), ...Object.keys(lines.items?.properties ?? {})]) {
      expect(name).not.toMatch(/price|total|sql|query|org|company|tenant|user|created/i);
    }
  });

  it("publishes its output schema", () => {
    const output = tool("create_order").outputSchema as ObjectSchema | undefined;
    const fields = ["city", "created_at", "currency", "customer", "customer_id", "lines", "order_date", "order_id", "total"];
    expect(sorted(output?.required)).toEqual(fields);
    expect(sorted(Object.keys(output?.properties ?? {}))).toEqual(fields);
  });
});

describe("no tool takes query text, a company or a user (SC-007)", () => {
  it("accepts only the contract's inputs, each closed except a page marker", () => {
    // cursor is the one free-text input: a page marker the server issued, at most 200 characters,
    // that the server checks before reading anything. list_company_members' is step 04's, and
    // list_orders' is signed and bound to the company and the filters.
    const allowed: Record<string, string[]> = {
      list_company_members: ["cursor"],
      list_orders: ["cursor", "customer_id", "from_date", "page_size", "product_code", "to_date"],
      get_sales_summary: ["from_month", "group_by", "limit", "to_month"],
      create_order: ["customer_id", "lines", "order_date"],
    };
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
