// Splits a policy document into one passage per numbered rule (research R6), for `npm run embed`
// and add_policy_document. A passage is cited by its document and the line its rule starts on.
//
// The format: an optional first line "# Title", then rules that each start with "<n>. ". A line
// carries on the rule above it when it is indented, or when it comes straight after the rule with no
// blank line between (a line the editor wrapped). Text before the first rule, headings, and
// unindented text after a blank line are not part of any rule, and are skipped. This file has no
// Worker-only import, so the Node scripts use it too.

/** The limits from contracts/mcp-tools.md. */
export const LIMITS = { rules: 50, characters: 20_000, ruleCharacters: 1_000 } as const;

export interface Passage {
  /** The 1-based line of the rule's first line in the document. */
  line: number;
  /** The rule as written, with its number, and any indented lines joined on with a space. */
  content: string;
}

export interface SplitDocument {
  title: string | null;
  passages: Passage[];
}

/** A document that can't be split. The message is for the person and names the limit or problem. */
export class SplitError extends Error {
  override name = "SplitError";
}

const RULE = /^(\d{1,3})\.\s+\S/;
const TITLE = /^#\s+(\S.*)$/;
const HEADING = /^#{1,6}\s/;
const count = (n: number) => n.toLocaleString("en-US");

export function splitRules(text: string): SplitDocument {
  if (text.length > LIMITS.characters) {
    throw new SplitError(`This document has ${count(text.length)} characters; the limit is ${count(LIMITS.characters)}.`);
  }
  // A byte order mark from some editors would hide the title on line 1.
  const lines = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  let title: string | null = null;
  const passages: Passage[] = [];
  const numbers: string[] = [];
  let current: Passage | null = null;
  let afterBlank = false;

  lines.forEach((raw, index) => {
    const line = raw.trimEnd();
    if (line.trim() === "") {
      afterBlank = true;
      return;
    }
    const indented = /^\s/.test(raw);
    const blankBefore = afterBlank;
    afterBlank = false;
    const titleMatch = TITLE.exec(line);
    if (titleMatch && title === null && passages.length === 0) {
      title = titleMatch[1] ?? null;
      return;
    }
    const rule = RULE.exec(line);
    if (rule && !indented) {
      current = { line: index + 1, content: line.trim() };
      passages.push(current);
      numbers.push(rule[1] ?? String(passages.length));
      return;
    }
    if (current !== null && !HEADING.test(line) && (indented || !blankBefore)) {
      current.content = `${current.content} ${line.trim()}`;
      return;
    }
    // A heading or other text that isn't part of a rule ends the rule above it.
    current = null;
  });

  if (passages.length === 0) {
    throw new SplitError("No numbered rules were found. Write each rule on its own line, starting with 1., 2., 3.");
  }
  if (passages.length > LIMITS.rules) {
    throw new SplitError(`This document has ${passages.length} rules; the limit is ${LIMITS.rules}.`);
  }
  passages.forEach((passage, i) => {
    if (passage.content.length > LIMITS.ruleCharacters) {
      throw new SplitError(
        `Rule ${numbers[i]} has ${count(passage.content.length)} characters; the limit is ${count(LIMITS.ruleCharacters)}.`,
      );
    }
  });
  return { title, passages };
}
