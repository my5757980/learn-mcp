import { describe, expect, it } from "vitest";
import { sameValue, scoreCalls, summarize } from "../../evals/tool-choice-score";

// The tool-choice scorer (evals/tool-choice-score.ts; spec.md FR-005): a tool matches by name, and its
// arguments by the expected keys and values.

const ORDER = {
  tool: "create_order",
  arguments: {
    customer_id: 7,
    lines: [
      { product_code: "P-02", quantity: 3 },
      { product_code: "P-05", quantity: 1 },
    ],
  },
};

describe("scoreCalls", () => {
  it("passes the expected tool with the expected arguments", () => {
    expect(scoreCalls(ORDER, [{ name: "create_order", input: ORDER.arguments }])).toEqual({
      chosen: "create_order",
      toolMatches: true,
      argumentsMatch: true,
      wrong: [],
      pass: true,
    });
  });

  it("leaves arguments the prompt didn't state free", () => {
    const score = scoreCalls({ tool: "list_orders", arguments: { customer_id: 19 } }, [
      { name: "list_orders", input: { customer_id: 19, page_size: 20 } },
    ]);
    expect(score.pass).toBe(true);
  });

  it("fails another tool, and says which one was chosen", () => {
    const score = scoreCalls({ tool: "list_orders", arguments: { customer_id: 19 } }, [{ name: "get_sales_summary", input: { group_by: "customer" } }]);
    expect(score).toMatchObject({ chosen: "get_sales_summary", toolMatches: false, argumentsMatch: false, wrong: ["customer_id"], pass: false });
  });

  it("fails a wrong or missing value, and names the argument", () => {
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { ...ORDER.arguments, customer_id: 8 } }]).wrong).toEqual(["customer_id"]);
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { lines: ORDER.arguments.lines } }]).wrong).toEqual(["customer_id"]);
    // A number given as text is another value: the server's schema would refuse it.
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { ...ORDER.arguments, customer_id: "7" } }]).pass).toBe(false);
  });

  it("takes an order's lines in any order, but not a line more or less", () => {
    const reversed = [...ORDER.arguments.lines].reverse();
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { customer_id: 7, lines: reversed } }]).pass).toBe(true);
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { customer_id: 7, lines: reversed.slice(1) } }]).wrong).toEqual(["lines"]);
    const extra = [...reversed, { product_code: "P-09", quantity: 1 }];
    expect(scoreCalls(ORDER, [{ name: "create_order", input: { customer_id: 7, lines: extra } }]).pass).toBe(false);
  });

  it("scores the first call of the expected tool when the model made several", () => {
    const score = scoreCalls({ tool: "list_orders", arguments: { customer_id: 19 } }, [
      { name: "list_my_companies", input: {} },
      { name: "list_orders", input: { customer_id: 19 } },
    ]);
    expect(score).toMatchObject({ chosen: "list_orders", pass: true });
  });

  it("fails when the model called no tool", () => {
    expect(scoreCalls({ tool: "view_draft", arguments: {} }, [])).toEqual({
      chosen: null,
      toolMatches: false,
      argumentsMatch: false,
      wrong: [],
      pass: false,
    });
  });

  it("passes a tool with no expected arguments whatever its input", () => {
    expect(scoreCalls({ tool: "view_draft", arguments: {} }, [{ name: "view_draft", input: undefined }]).pass).toBe(true);
  });
});

describe("sameValue", () => {
  it("compares text without surrounding spaces, and everything else exactly", () => {
    expect(sameValue("P-01", " P-01 ")).toBe(true);
    expect(sameValue("P-01", "p-01")).toBe(false);
    expect(sameValue(500000, 500000)).toBe(true);
    expect(sameValue(500000, 500000.5)).toBe(false);
    expect(sameValue(null, undefined)).toBe(false);
    expect(sameValue(["P-03"], ["P-03"])).toBe(true);
    expect(sameValue(["P-03"], "P-03")).toBe(false);
  });
});

describe("summarize", () => {
  it("counts the passes overall and for each asker", () => {
    expect(
      summarize([
        { asker: "manager", pass: true },
        { asker: "manager", pass: false },
        { asker: "staff", pass: true },
      ]),
    ).toEqual({ all: { passed: 2, total: 3 }, manager: { passed: 1, total: 2 }, staff: { passed: 1, total: 1 } });
  });
});
