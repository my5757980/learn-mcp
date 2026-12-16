import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CONFIRM_TTL_SECONDS } from "../../src/security/confirm";
import { SEND_TIMEOUT_MS, USED_CONFIRMATION_MS, UserState } from "../../src/state/user-state";
import { userState } from "../../src/state/user-state-client";
import { pause } from "../helpers/mcp-client";

// Step 11: each person's own object (specs/step-11-durable-objects/contracts/user-state.md). Every
// test uses its own made-up person, so no object carries anything from one test to the next.

/** A made-up person in a made-up company, different on every call. */
function newPerson(orgId = `org-${crypto.randomUUID()}`) {
  return { orgId, userId: `person-${crypto.randomUUID()}` };
}

describe("which object a person gets (research R2, FR-004)", () => {
  it("is named from the company and the person, with step 07's helper", () => {
    expect(userState({ orgId: "fixture-a", userId: "person-1" }).id.name).toBe("org:fixture-a:user:person-1");
  });

  it("is a different object for the same person ID in two companies", () => {
    const person = newPerson();
    const inA = userState({ orgId: "fixture-a", userId: person.userId });
    const inB = userState({ orgId: "saffron-retail", userId: person.userId });
    expect(inA.id.equals(inB.id)).toBe(false);
    expect(inA.id.toString()).not.toBe(inB.id.toString());
  });

  it("is a different object for two people in one company", () => {
    const one = newPerson("fixture-a");
    const other = newPerson("fixture-a");
    expect(userState(one).id.equals(userState(other).id)).toBe(false);
  });

  it("is the same object every time for the same company and person", () => {
    const person = newPerson();
    expect(userState(person).id.equals(userState({ ...person }).id)).toBe(true);
  });

  it("is an instance of the UserState class this Worker exports", async () => {
    const isUserState = await runInDurableObject(userState(newPerson()), (instance) => instance instanceof UserState);
    expect(isUserState).toBe(true);
  });
});

describe("the draft in the object (contracts/user-state.md, User Story 1)", () => {
  it("has no draft at first", async () => {
    expect(await userState(newPerson()).getDraft()).toBeNull();
  });

  it("keeps a draft built over several calls", async () => {
    const state = userState(newPerson());
    expect(await state.addToDraft({ customer_id: 1 })).toMatchObject({
      ok: true,
      changes: [{ kind: "customer", from: null, to: 1 }],
    });
    await state.addToDraft({ lines: [{ product_code: "P-1", quantity: 5 }] });
    expect(
      await state.addToDraft({ lines: [{ product_code: "P-2", quantity: 3 }, { product_code: "P-1", quantity: 8 }] }),
    ).toMatchObject({
      ok: true,
      changes: [
        { kind: "added", product_code: "P-2", quantity: 3 },
        { kind: "quantity", product_code: "P-1", from: 5, to: 8 },
      ],
    });
    expect(await state.getDraft()).toMatchObject({
      customer_id: 1,
      lines: [
        { product_code: "P-1", quantity: 8 },
        { product_code: "P-2", quantity: 3 },
      ],
    });
  });

  it("keeps the draft in storage, so it is still there after the object leaves memory", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
    await evictDurableObject(state);
    expect(await state.getDraft()).toMatchObject({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
  });

  it("refuses a 21st product and keeps the draft as it was", async () => {
    const state = userState(newPerson());
    const twenty = Array.from({ length: 20 }, (_, index) => ({ product_code: `P-${index + 1}`, quantity: 1 }));
    await state.addToDraft({ lines: twenty });
    expect(await state.addToDraft({ lines: [{ product_code: "P-99", quantity: 1 }] })).toEqual({
      ok: false,
      reason: "too_many_lines",
      current: 20,
      adding: 1,
    });
    expect((await state.getDraft())?.lines).toHaveLength(20);
  });

  it("doesn't change the draft's time when it is only viewed", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1 });
    const before = await state.getDraft();
    await pause(5);
    await state.getDraft();
    expect((await state.getDraft())?.updated_at).toBe(before?.updated_at);
  });

  it("clears the products named, then the whole draft", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }, { product_code: "P-2", quantity: 3 }] });
    expect(await state.clearFromDraft(["P-1"])).toMatchObject({
      ok: true,
      draft: { customer_id: 1, lines: [{ product_code: "P-2", quantity: 3 }] },
      changes: [{ kind: "removed", product_code: "P-1", quantity: 5 }],
    });
    expect(await state.clearFromDraft()).toMatchObject({ ok: true, draft: null });
    expect(await state.getDraft()).toBeNull();
    expect(await state.clearFromDraft()).toEqual({ ok: true, draft: null, changes: [] });
  });

  it("keeps each person's draft to them, and to the company it was made in", async () => {
    const person = newPerson("fixture-a");
    await userState(person).addToDraft({ customer_id: 1 });
    expect(await userState({ orgId: "saffron-retail", userId: person.userId }).getDraft()).toBeNull();
    expect(await userState(newPerson("fixture-a")).getDraft()).toBeNull();
    expect(await userState(person).getDraft()).toMatchObject({ customer_id: 1 });
  });
});

describe("sending the draft in two steps (contracts/user-state.md, User Story 2)", () => {
  /** A new person's object, holding a draft for customer 1 with five of P-1. */
  async function withDraft() {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }] });
    return state;
  }

  /** Moves the "being sent" mark back by more than SEND_TIMEOUT_MS, as if the send had stopped. */
  async function interruptSend(state: ReturnType<typeof userState>) {
    await runInDurableObject(state, (_instance, objectState) => {
      const kv = objectState.storage.kv;
      const sending = kv.get<{ token: string; since: number }>("sending");
      if (sending === undefined) throw new Error("no send to interrupt");
      kv.put("sending", { ...sending, since: Date.now() - SEND_TIMEOUT_MS - 1 });
    });
  }

  it("refuses to send no draft, a draft with no customer and a draft with no lines", async () => {
    const state = userState(newPerson());
    expect(await state.beginSend()).toEqual({ ok: false, reason: "empty" });
    await state.addToDraft({ lines: [{ product_code: "P-1", quantity: 1 }] });
    expect(await state.beginSend()).toEqual({ ok: false, reason: "no_customer" });
    const other = userState(newPerson());
    await other.addToDraft({ customer_id: 1 });
    expect(await other.beginSend()).toEqual({ ok: false, reason: "no_lines" });
  });

  it("lets one send begin, with the draft and a token, and refuses a second", async () => {
    const state = await withDraft();
    expect(await state.beginSend()).toEqual({
      ok: true,
      token: expect.stringMatching(/^[0-9a-f-]{36}$/),
      draft: { customer_id: 1, lines: [{ product_code: "P-1", quantity: 5 }], updated_at: expect.any(Number) },
    });
    expect(await state.beginSend()).toEqual({ ok: false, reason: "busy" });
  });

  it("refuses changes while the draft is being sent", async () => {
    const state = await withDraft();
    await state.beginSend();
    expect(await state.addToDraft({ customer_id: 2 })).toEqual({ ok: false, reason: "sending" });
    expect(await state.clearFromDraft()).toEqual({ ok: false, reason: "sending" });
    expect(await state.getDraft()).toMatchObject({ customer_id: 1 });
  });

  it("clears the draft when the send finishes with its own token, and not with another", async () => {
    const state = await withDraft();
    const begun = await state.beginSend();
    if (!begun.ok) throw new Error("the send didn't begin");
    expect(await state.finishSend("another-token")).toEqual({ cleared: false });
    expect(await state.getDraft()).not.toBeNull();
    expect(await state.finishSend(begun.token)).toEqual({ cleared: true });
    expect(await state.getDraft()).toBeNull();
    expect(await state.beginSend()).toEqual({ ok: false, reason: "empty" });
  });

  it("keeps the draft when a send is given up, so it can be sent again", async () => {
    const state = await withDraft();
    const begun = await state.beginSend();
    if (!begun.ok) throw new Error("the send didn't begin");
    expect(await state.abortSend("another-token")).toEqual({ released: false, expired: false });
    expect(await state.abortSend(begun.token)).toEqual({ released: true, expired: false });
    expect(await state.getDraft()).toMatchObject({ customer_id: 1 });
    expect(await state.beginSend()).toMatchObject({ ok: true });
  });

  it("treats a send that didn't finish in time as interrupted: refuses once, then sends", async () => {
    const state = await withDraft();
    await state.beginSend();
    await interruptSend(state);
    expect(await state.beginSend()).toEqual({ ok: false, reason: "interrupted" });
    expect(await state.beginSend()).toMatchObject({ ok: true });
  });

  it("lets a draft whose send was interrupted be changed, and still warns before sending it", async () => {
    const state = await withDraft();
    await state.beginSend();
    await interruptSend(state);
    expect(await state.addToDraft({ lines: [{ product_code: "P-2", quantity: 1 }] })).toMatchObject({ ok: true });
    expect(await state.beginSend()).toEqual({ ok: false, reason: "interrupted" });
  });

  it("doesn't clear a draft whose send outlived its mark, and warns before it is sent again", async () => {
    const state = await withDraft();
    const begun = await state.beginSend();
    if (!begun.ok) throw new Error("the send didn't begin");
    await interruptSend(state);
    expect(await state.finishSend(begun.token)).toEqual({ cleared: false });
    expect(await state.getDraft()).toMatchObject({ customer_id: 1 });
    expect(await state.beginSend()).toEqual({ ok: false, reason: "interrupted" });
  });

  it("drops an interrupted send's mark with the whole draft", async () => {
    const state = await withDraft();
    await state.beginSend();
    await interruptSend(state);
    expect(await state.clearFromDraft()).toMatchObject({ ok: true, draft: null });
    await state.addToDraft({ customer_id: 2, lines: [{ product_code: "P-3", quantity: 1 }] });
    expect(await state.beginSend()).toMatchObject({ ok: true, draft: { customer_id: 2 } });
  });
});

describe("the change limit in the object (contracts/user-state.md, User Story 4)", () => {
  it("accepts 20 changes, then refuses with a wait, and a refusal stores nothing", async () => {
    const state = userState(newPerson());
    for (let index = 0; index < 20; index += 1) {
      expect(await state.takeWriteSlot(), `change ${index + 1}`).toEqual({ allowed: true });
    }
    const refused = await state.takeWriteSlot();
    expect(refused).toMatchObject({ allowed: false });
    if (refused.allowed) throw new Error("the 21st change was accepted");
    expect(refused.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(refused.retryAfterSeconds).toBeLessThanOrEqual(60);

    const stored = await runInDurableObject(state, (_instance, objectState) => objectState.storage.kv.get<number[]>("recent_writes"));
    expect(stored).toHaveLength(20);
    expect(await state.takeWriteSlot()).toMatchObject({ allowed: false });
    const after = await runInDurableObject(state, (_instance, objectState) => objectState.storage.kv.get<number[]>("recent_writes"));
    expect(after).toEqual(stored);
  });

  it("counts each person in each company on their own", async () => {
    const person = newPerson();
    const state = userState(person);
    for (let index = 0; index < 20; index += 1) await state.takeWriteSlot();
    expect(await state.takeWriteSlot()).toMatchObject({ allowed: false });
    expect(await userState(newPerson(person.orgId)).takeWriteSlot()).toEqual({ allowed: true });
    expect(await userState({ orgId: `${person.orgId}-other`, userId: person.userId }).takeWriteSlot()).toEqual({ allowed: true });
  });

  it("accepts again once the oldest change is more than a minute old", async () => {
    const state = userState(newPerson());
    for (let index = 0; index < 20; index += 1) await state.takeWriteSlot();
    // Every stored time moved back by a minute, as if the changes were made then.
    await runInDurableObject(state, (_instance, objectState) => {
      const kv = objectState.storage.kv;
      kv.put(
        "recent_writes",
        (kv.get<number[]>("recent_writes") ?? []).map((time) => time - 60_000),
      );
    });
    expect(await state.takeWriteSlot()).toEqual({ allowed: true });
    const stored = await runInDurableObject(state, (_instance, objectState) => objectState.storage.kv.get<number[]>("recent_writes"));
    expect(stored).toHaveLength(1);
  });
});

describe("the confirmations a person has used (step 20)", () => {
  it("each works once, also when two calls bring it at the same moment, and another person's is another", async () => {
    const person = newPerson();
    const state = userState(person);
    const id = crypto.randomUUID();
    expect((await Promise.all([state.useConfirmation(id), state.useConfirmation(id)])).sort()).toEqual([false, true]);
    expect(await state.useConfirmation(id)).toBe(false);
    expect(await state.useConfirmation(crypto.randomUUID())).toBe(true);
    expect(await userState(newPerson(person.orgId)).useConfirmation(id)).toBe(true);
  });

  it("are remembered for longer than a confirmation lasts, then forgotten by the alarm", async () => {
    expect(USED_CONFIRMATION_MS).toBeGreaterThan(CONFIRM_TTL_SECONDS * 1000);
    const state = userState(newPerson());
    const [old, recent] = [crypto.randomUUID(), crypto.randomUUID()];
    await state.useConfirmation(old);
    await runInDurableObject(state, (_instance, objectState) => {
      objectState.storage.kv.put("used_confirmations", [{ id: old, at: Date.now() - USED_CONFIRMATION_MS }]);
    });
    await state.useConfirmation(recent);
    const inside = () =>
      runInDurableObject(state, async (_instance, objectState) => ({
        alarm: await objectState.storage.getAlarm(),
        used: objectState.storage.kv.get<{ id: string; at: number }[]>("used_confirmations"),
      }));
    const before = await inside();
    expect(before.used?.map((one) => one.id)).toEqual([recent]);
    expect(before.alarm).toBe((before.used?.[0].at ?? 0) + USED_CONFIRMATION_MS);

    await runInDurableObject(state, (_instance, objectState) => {
      objectState.storage.kv.put("used_confirmations", [{ id: recent, at: Date.now() - USED_CONFIRMATION_MS }]);
    });
    expect(await runDurableObjectAlarm(state)).toBe(true);
    expect(await inside()).toEqual({ alarm: null, used: undefined });
  });
});

describe("the alarm: forgotten drafts and old change times clean themselves up (research R11, User Story 5)", () => {
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  /** What the object holds, read inside it: its alarm, its draft, its change times, its mark and its keys. */
  async function inside(state: ReturnType<typeof userState>) {
    return runInDurableObject(state, async (_instance, objectState) => ({
      alarm: await objectState.storage.getAlarm(),
      draft: objectState.storage.kv.get<{ updated_at: number }>("draft"),
      writes: objectState.storage.kv.get<number[]>("recent_writes"),
      sending: objectState.storage.kv.get<{ token: string; since: number }>("sending"),
      keys: [...objectState.storage.kv.list()].map(([key]) => key),
    }));
  }

  /** Moves one stored time back by `ms`, as if it was written then: the draft's, the mark's, or every change time. */
  async function moveBack(state: ReturnType<typeof userState>, what: "draft" | "sending" | "recent_writes", ms: number) {
    await runInDurableObject(state, (_instance, objectState) => {
      const kv = objectState.storage.kv;
      if (what === "recent_writes") {
        kv.put(what, (kv.get<number[]>(what) ?? []).map((time) => time - ms));
        return;
      }
      const value = kv.get<Record<string, number>>(what);
      if (value === undefined) throw new Error(`nothing stored under ${what}`);
      const field = what === "draft" ? "updated_at" : "since";
      kv.put(what, { ...value, [field]: value[field] - ms });
    });
  }

  it("is set for the draft's 24 hours, or for the newest change's minute when that comes first", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1 });
    let seen = await inside(state);
    expect(seen.alarm).toBe((seen.draft?.updated_at ?? 0) + DAY);

    await state.takeWriteSlot();
    seen = await inside(state);
    expect(seen.alarm).toBe((seen.writes?.at(-1) ?? 0) + MINUTE);
  });

  it("clears a draft last changed 25 hours ago, and keeps one changed 23 hours ago until its 24 hours (SC-005)", async () => {
    const forgotten = userState(newPerson());
    await forgotten.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    await moveBack(forgotten, "draft", 25 * HOUR);
    expect(await runDurableObjectAlarm(forgotten)).toBe(true);
    expect(await forgotten.getDraft()).toBeNull();
    expect(await inside(forgotten)).toMatchObject({ alarm: null, keys: [] });

    const recent = userState(newPerson());
    await recent.addToDraft({ customer_id: 1 });
    await moveBack(recent, "draft", 23 * HOUR);
    expect(await runDurableObjectAlarm(recent)).toBe(true);
    const seen = await inside(recent);
    expect(seen.draft).toBeDefined();
    expect(seen.alarm).toBe((seen.draft?.updated_at ?? 0) + DAY);
  });

  it("isn't moved when the draft is viewed", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1 });
    const before = (await inside(state)).alarm;
    expect(before).not.toBeNull();
    await state.getDraft();
    expect((await inside(state)).alarm).toBe(before);
  });

  it("drops change times older than a minute, and with nothing left the object stores nothing and has no alarm", async () => {
    const state = userState(newPerson());
    for (let index = 0; index < 3; index += 1) await state.takeWriteSlot();
    await moveBack(state, "recent_writes", 61_000);
    expect(await runDurableObjectAlarm(state)).toBe(true);
    expect(await inside(state)).toMatchObject({ alarm: null, keys: [] });
  });

  it("keeps the change times still within the minute, and wakes again for them", async () => {
    const state = userState(newPerson());
    await state.takeWriteSlot();
    await moveBack(state, "recent_writes", 61_000);
    await state.takeWriteSlot();
    expect(await runDurableObjectAlarm(state)).toBe(true);
    const seen = await inside(state);
    expect(seen.writes).toHaveLength(1);
    expect(seen.alarm).toBe((seen.writes?.[0] ?? 0) + MINUTE);
  });

  it("lets a due draft wait for a send that began less than a minute ago, then clears it with the mark", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    expect(await state.beginSend()).toMatchObject({ ok: true });
    await moveBack(state, "draft", 25 * HOUR);
    expect(await runDurableObjectAlarm(state)).toBe(true);
    const waiting = await inside(state);
    expect(waiting.draft).toBeDefined();
    expect(waiting.alarm).toBe((waiting.sending?.since ?? 0) + SEND_TIMEOUT_MS);

    await moveBack(state, "sending", SEND_TIMEOUT_MS + 1);
    expect(await runDurableObjectAlarm(state)).toBe(true);
    expect(await inside(state)).toMatchObject({ alarm: null, keys: [] });
  });

  it("clears, with its mark, a draft whose 24 hours ran out during a send that then failed, and says so", async () => {
    // Without this, the answer would say "The draft is kept" and the alarm would delete it at once
    // (end-of-step review, round 1).
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    const begun = await state.beginSend();
    if (!begun.ok) throw new Error("the send didn't begin");
    await moveBack(state, "draft", 25 * HOUR);
    expect(await state.abortSend(begun.token)).toEqual({ released: true, expired: true });
    expect(await inside(state)).toMatchObject({ alarm: null, keys: [] });
  });

  it("restarts the 24 hours when the draft changes (User Story 5, scenario 2)", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1 });
    await moveBack(state, "draft", 20 * HOUR);
    const before = Date.now();
    await state.addToDraft({ lines: [{ product_code: "P-1", quantity: 1 }] });
    expect((await inside(state)).draft?.updated_at).toBeGreaterThanOrEqual(before);
    // 25 hours after the draft began, but 5 hours after its last change: it stays.
    await moveBack(state, "draft", 5 * HOUR);
    expect(await runDurableObjectAlarm(state)).toBe(true);
    const seen = await inside(state);
    expect(seen.draft).toBeDefined();
    expect(seen.alarm).toBe((seen.draft?.updated_at ?? 0) + DAY);
  });

  it("treats a draft whose 24 hours ran out as gone before the alarm runs: not shown, not sent, not revived", async () => {
    // An alarm can run late, so the 24 hours can't depend on it (end-of-step review, round 2).
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    await moveBack(state, "draft", 25 * HOUR);
    expect(await state.getDraft()).toBeNull();
    expect(await state.beginSend()).toEqual({ ok: false, reason: "empty" });
    expect((await inside(state)).sending).toBeUndefined();

    const before = Date.now();
    expect(await state.addToDraft({ lines: [{ product_code: "P-2", quantity: 1 }] })).toMatchObject({
      ok: true,
      draft: { customer_id: null, lines: [{ product_code: "P-2", quantity: 1 }] },
      changes: [{ kind: "added", product_code: "P-2", quantity: 1 }],
    });
    const seen = await inside(state);
    expect(seen.draft?.updated_at).toBeGreaterThanOrEqual(before);
    expect(seen.alarm).toBe((seen.draft?.updated_at ?? 0) + DAY);
  });

  it("deletes a draft whose 24 hours ran out when it is cleared before the alarm runs, and keeps no alarm", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    await moveBack(state, "draft", 25 * HOUR);
    expect(await state.clearFromDraft(["P-1"])).toEqual({ ok: true, draft: null, changes: [] });
    expect(await inside(state)).toMatchObject({ alarm: null, keys: [] });
  });

  it("still sets the alarm for a stored draft whose 24 hours ran out, so it is deleted", async () => {
    const state = userState(newPerson());
    await state.addToDraft({ customer_id: 1 });
    await moveBack(state, "draft", 25 * HOUR);
    await state.takeWriteSlot();
    // Due at once, not a minute away for the change time. The runtime may already have run it.
    const seen = await inside(state);
    expect(seen.draft === undefined || (seen.alarm !== null && seen.alarm <= Date.now())).toBe(true);
    await runDurableObjectAlarm(state);
    expect((await inside(state)).draft).toBeUndefined();
  });
});
