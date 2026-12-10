import { describe, expect, it } from "vitest";
import { LIMITS, SplitError, splitRules } from "../src/retrieval/split";

// One passage per numbered rule, cited by the rule's first line (research R6;
// specs/step-08-semantic-search-pgvector/contracts/mcp-tools.md, add_policy_document).

const NO_RULES = "No numbered rules were found. Write each rule on its own line, starting with 1., 2., 3.";

describe("splitting a policy document into rules", () => {
  it("makes one passage per numbered rule, with the line of the rule's first line", () => {
    const doc = splitRules(
      "# Discount policy\n1. New customers get at most 10%.\n2. Returning customers\n   with five orders get 15%.\n\n3. Staff get 20%.",
    );
    expect(doc.title).toBe("Discount policy");
    expect(doc.passages).toEqual([
      { line: 2, content: "1. New customers get at most 10%." },
      { line: 3, content: "2. Returning customers with five orders get 15%." },
      { line: 6, content: "3. Staff get 20%." },
    ]);
  });

  it("ignores text that isn't a rule, and counts lines the same with Windows line endings", () => {
    const doc = splitRules("Read this first.\r\n1. One rule.\r\n\r\n2. Another rule.");
    expect(doc.title).toBeNull();
    expect(doc.passages).toEqual([
      { line: 2, content: "1. One rule." },
      { line: 4, content: "2. Another rule." },
    ]);
  });

  // Found in the end-of-step review (T053): wrapped lines and indented paragraphs were dropped without
  // a word, so a search could cite only half of a rule.
  it("joins a wrapped line onto its rule, and an indented paragraph after a blank line", () => {
    const doc = splitRules(
      "1. Refunds are given within 30 days\nonly with the original receipt.\n\n   Sale items are final.\n2. Exchanges are free.",
    );
    expect(doc.passages).toEqual([
      { line: 1, content: "1. Refunds are given within 30 days only with the original receipt. Sale items are final." },
      { line: 5, content: "2. Exchanges are free." },
    ]);
  });

  it("skips headings, unindented text after a blank line, and a byte order mark", () => {
    const doc = splitRules("﻿# Returns\n1. One rule.\n## Notes\n   Not part of rule 1.\n\nNot a rule either.\n   Nor this.\n2. Another rule.");
    expect(doc.title).toBe("Returns");
    expect(doc.passages).toEqual([
      { line: 2, content: "1. One rule." },
      { line: 8, content: "2. Another rule." },
    ]);
  });

  it("refuses a document with no numbered rule", () => {
    expect(() => splitRules("# A title\nJust a paragraph, no rules.")).toThrow(new SplitError(NO_RULES));
    expect(() => splitRules("")).toThrow(new SplitError(NO_RULES));
  });

  it("refuses more than 50 rules", () => {
    const text = Array.from({ length: LIMITS.rules + 1 }, (_, i) => `${i + 1}. Rule number ${i + 1}.`).join("\n");
    expect(() => splitRules(text)).toThrow(new SplitError("This document has 51 rules; the limit is 50."));
  });

  it("refuses a rule over 1,000 characters, naming the rule", () => {
    const text = `1. Short.\n2. ${"x".repeat(LIMITS.ruleCharacters)}`;
    expect(() => splitRules(text)).toThrow(new SplitError("Rule 2 has 1,003 characters; the limit is 1,000."));
  });

  it("refuses more than 20,000 characters", () => {
    const text = `1. ${"y".repeat(LIMITS.characters)}`;
    expect(() => splitRules(text)).toThrow(new SplitError("This document has 20,003 characters; the limit is 20,000."));
  });
});
