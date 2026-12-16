// What a request declared, from its 2026-07-28 envelope (specs/step-14-tasks/research.md R1, R3, R9;
// FR-008, FR-013). Pure.
import { CLIENT_CAPABILITIES_META_KEY } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";
import { declaresForms, declaresLinks, declaresTasks } from "../../src/tasks/declared";

const TASKS = "io.modelcontextprotocol/tasks";
const envelope = (capabilities: unknown) => ({ [CLIENT_CAPABILITIES_META_KEY]: capabilities });

describe("declaring Tasks", () => {
  it("counts an object under the extension's ID", () => {
    expect(declaresTasks(envelope({ extensions: { [TASKS]: {} } }))).toBe(true);
    expect(declaresTasks(envelope({ extensions: { [TASKS]: { version: "2026-07-28" }, "io.modelcontextprotocol/ui": {} } }))).toBe(true);
  });

  it.each([
    ["no envelope", undefined],
    ["an envelope without capabilities", {}],
    ["no extensions", envelope({ elicitation: {} })],
    ["other extensions only", envelope({ extensions: { "io.modelcontextprotocol/ui": {} } })],
    ["true instead of an object", envelope({ extensions: { [TASKS]: true } })],
    ["null", envelope({ extensions: { [TASKS]: null } })],
    ["a list", envelope({ extensions: { [TASKS]: [] } })],
    ["the 2025 tasks capability", envelope({ tasks: { requests: { tools: { call: {} } } } })],
    ["capabilities that aren't an object", envelope("tasks")],
  ])("doesn't count %s", (_name, value) => {
    expect(declaresTasks(value)).toBe(false);
  });
});

describe("declaring form elicitation", () => {
  it("counts elicitation.form, and a bare elicitation: {}", () => {
    expect(declaresForms(envelope({ elicitation: { form: {} } }))).toBe(true);
    expect(declaresForms(envelope({ elicitation: { form: {}, url: {} } }))).toBe(true);
    expect(declaresForms(envelope({ elicitation: {} }))).toBe(true);
  });

  it.each([
    ["no elicitation", envelope({ extensions: { [TASKS]: {} } })],
    ["URL mode alone", envelope({ elicitation: { url: {} } })],
    ["elicitation that isn't an object", envelope({ elicitation: true })],
    ["no envelope", undefined],
  ])("doesn't count %s", (_name, value) => {
    expect(declaresForms(value)).toBe(false);
  });
});

// Step 20: the plans page is opened by a URL-mode question, which a client has to name.
describe("declaring URL elicitation", () => {
  it("counts elicitation.url, alone or beside forms", () => {
    expect(declaresLinks(envelope({ elicitation: { url: {} } }))).toBe(true);
    expect(declaresLinks(envelope({ elicitation: { form: {}, url: {} } }))).toBe(true);
  });

  it.each([
    ["a bare elicitation: {}, which means forms only", envelope({ elicitation: {} })],
    ["forms alone", envelope({ elicitation: { form: {} } })],
    ["true instead of an object", envelope({ elicitation: { url: true } })],
    ["no elicitation", envelope({ extensions: { [TASKS]: {} } })],
    ["no envelope", undefined],
  ])("doesn't count %s", (_name, value) => {
    expect(declaresLinks(value)).toBe(false);
  });
});
