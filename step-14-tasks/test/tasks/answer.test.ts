import { describe, expect, it } from "vitest";
import { readAnswer } from "../../src/tasks/answer";
import { CONFIRM_KEY } from "../../src/tasks/names";

// Step 14: reading the answer to a task's one question, the confirmation of a report over 12 months
// (specs/step-14-tasks/research.md R9; contracts/tasks-extension.md "tasks/update", step 3). Pure:
// the SDK lifts `inputResponses` out of the params and drops an entry that isn't a bare response
// object, naming its key; both go in, and what the request says about the question comes out.

const accept = (confirm: unknown) => ({ action: "accept", content: { confirm } });

describe("the answer to confirm-period (research R9)", () => {
  it("confirms with accept and confirm true", () => {
    expect(CONFIRM_KEY).toBe("confirm-period");
    expect(readAnswer({ [CONFIRM_KEY]: accept(true) })).toEqual({ kind: "answer", answer: "confirmed" });
  });

  it("declines with accept and confirm false, with decline, and with cancel", () => {
    expect(readAnswer({ [CONFIRM_KEY]: accept(false) })).toEqual({ kind: "answer", answer: "declined" });
    expect(readAnswer({ [CONFIRM_KEY]: { action: "decline" } })).toEqual({ kind: "answer", answer: "declined" });
    expect(readAnswer({ [CONFIRM_KEY]: { action: "cancel" } })).toEqual({ kind: "answer", answer: "declined" });
  });

  it("reads an answer that carries the result's own _meta", () => {
    expect(readAnswer({ [CONFIRM_KEY]: { ...accept(true), _meta: { note: "from the form" } } })).toEqual({ kind: "answer", answer: "confirmed" });
  });

  it.each([
    ["a string", "yes"],
    ["true alone", true],
    ["null", null],
    ["a list", [accept(true)]],
    ["an empty object", {}],
    ["accept without content", { action: "accept" }],
    ["accept with empty content", { action: "accept", content: {} }],
    ["accept with confirm as text", accept("true")],
    ["accept with confirm as a number", accept(1)],
    ["an action in capitals", { action: "ACCEPT", content: { confirm: true } }],
    ["an unknown action", { action: "maybe" }],
    ["a wrapped result", { method: "elicitation/create", result: accept(true) }],
  ])("finds any other shape invalid: %s", (_name, entry) => {
    expect(readAnswer({ [CONFIRM_KEY]: entry })).toEqual({ kind: "invalid" });
  });

  it("finds the answer invalid when the SDK dropped its entry, whatever else came", () => {
    expect(readAnswer({}, [CONFIRM_KEY])).toEqual({ kind: "invalid" });
    expect(readAnswer({ [CONFIRM_KEY]: accept(true) }, [CONFIRM_KEY])).toEqual({ kind: "invalid" });
  });

  it("finds no answer without the confirm-period key", () => {
    expect(readAnswer(undefined)).toEqual({ kind: "none" });
    expect(readAnswer({})).toEqual({ kind: "none" });
    expect(readAnswer({ "confirm-periods": accept(true), confirm: accept(true) })).toEqual({ kind: "none" });
    // Not a map of responses at all: the SDK reads that as no responses.
    expect(readAnswer("confirm-period")).toEqual({ kind: "none" });
    expect(readAnswer([accept(true)])).toEqual({ kind: "none" });
  });

  it("ignores every other key, and another dropped key", () => {
    const responses = { [CONFIRM_KEY]: accept(true), other: "anything", "another-question": { action: "decline" } };
    expect(readAnswer(responses, ["other"])).toEqual({ kind: "answer", answer: "confirmed" });
    expect(readAnswer({ other: accept(true) }, ["another"])).toEqual({ kind: "none" });
  });
});
