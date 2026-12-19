import { createRequestStateCodec } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { CONFIRM_INPUT, ConfirmationSpentError, bindValue, spend } from "../../src/security/confirm";
import { sealShort } from "../../src/security/short-seal";
import { callOnce, confirmationIn, connectClient } from "../helpers/mcp-client";
import { asOwner } from "../helpers/pg";
import { type RawAnswer, rawClient, textOf } from "../helpers/raw-client";
import { type Caller, type Shop, callerFor, closeCallers, data, inCompany, newShop, personIn, refusal, rowsOf } from "../helpers/shop";
import { workerWith } from "../helpers/worker-with";

// A tool that commits money or takes something away asks the person first: with a form where the client has one, and
// with a second call where it doesn't. A confirmation that is missing, copied wrong, expired, used already, or made for
// another call, person or company is refused, and nothing changes.

const NOTHING = "Nothing was changed.";
const OTHER_CALL = "Not done: the confirmation was made for a different call: other arguments, another person or another company.";

let shop: Shop;

/** Two orders wait for a manager: 1, of two bags of rice for 13,000, and 2, of ten kilos of sugar. */
async function shopWithOrders(): Promise<Shop> {
  const made = await newShop();
  const staff = await callerFor(made.staff);
  data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "RICE", quantity: 2 }] }));
  data(await staff("create_purchase_order", { supplier: "1", lines: [{ product: "SUGAR", quantity: 10 }] }));
  return made;
}

/** Where an order stands, straight from the database. */
async function statusOf(orgId: string, order: number): Promise<string | undefined> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<{ status: string }>(
      "SELECT status FROM public.purchase_order_events WHERE org_id = $1 AND order_number = $2 ORDER BY event_number DESC LIMIT 1",
      [orgId, order],
    );
    return rows[0]?.status;
  });
}

beforeEach(async () => {
  shop = await shopWithOrders();
});
afterAll(closeCallers);

/** A caller that sends exactly what the test says, with no confirmation added. */
const asking = (person: Shop["manager"]) => callerFor(person, callOnce);

describe("a form, for a client that has them", () => {
  /** What a client sends back once the person has filled in the form. */
  const filledIn = (typed: string, asked?: RawAnswer) => ({
    inputResponses: { [CONFIRM_INPUT]: { action: "accept", content: { typed } } },
    ...(asked === undefined ? {} : { requestState: asked.result?.requestState }),
  });

  it("says exactly what will happen, and the tool acts only after the typed word", async () => {
    const client = rawClient(shop.manager.token);
    const asked = await client.callTool("approve_purchase_order", { order_number: 1 });
    expect(asked.result, asked.raw).toMatchObject({ resultType: "input_required", requestState: expect.any(String) });
    const form = (asked.result?.inputRequests as Record<string, { params: { message: string } }>)[CONFIRM_INPUT]!.params.message;
    expect(form).toBe(
      'This approves purchase order 1 to "Karim Traders": 1 product for 13,000.00 PKR. ' +
        "It waits because: Every order here needs an approval. Type APPROVE to confirm.",
    );
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");

    const done = await client.callTool("approve_purchase_order", { order_number: 1 }, filledIn(" approve ", asked));
    expect(done.result?.isError, done.raw).not.toBe(true);
    expect(textOf(done)).toContain("Approved.");
    expect(await statusOf(shop.orgId, 1)).toBe("approved");
  });

  it("changes nothing when the person declines, closes the form or types another word", async () => {
    const client = rawClient(shop.manager.token);
    const asked = await client.callTool("approve_purchase_order", { order_number: 1 });
    const { requestState } = asked.result as { requestState: string };
    for (const action of ["decline", "cancel"]) {
      const answer = await client.callTool("approve_purchase_order", { order_number: 1 }, { inputResponses: { [CONFIRM_INPUT]: { action } }, requestState });
      expect(textOf(answer), action).toBe(`Not done: the user didn't confirm. ${NOTHING}`);
    }
    const mistyped = await client.callTool("approve_purchase_order", { order_number: 1 }, filledIn("yes", asked));
    expect(textOf(mistyped)).toBe(`Not done: the typed word didn't match APPROVE. ${NOTHING}`);
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
  });

  it("refuses an answer without its seal, with an expired one, and with one made for another order", async () => {
    const client = rawClient(shop.manager.token);
    const args = { order_number: 1 };
    const asked = await client.callTool("approve_purchase_order", args);
    expect(textOf(await client.callTool("approve_purchase_order", args, filledIn("APPROVE")))).toContain("Not done: the confirmation is missing.");
    expect(textOf(await client.callTool("approve_purchase_order", { order_number: 2 }, filledIn("APPROVE", asked)))).toContain(OTHER_CALL);
    // Sealed with the server's own key, for this very call, and a second too old.
    const expired = createRequestStateCodec<{ tool: string; id: string }>({
      key: env.CONFIRM_STATE_KEY,
      ttlSeconds: -1,
      bind: () => bindValue(shop.manager.identity, "approve_purchase_order", args),
    });
    // The codec hands the call's context to `bind`, which doesn't read it here.
    const requestState = await expired.mint({ tool: "approve_purchase_order", id: crypto.randomUUID() }, {} as never);
    expect(textOf(await client.callTool("approve_purchase_order", args, { ...filledIn("APPROVE"), requestState }))).toContain(
      "Not done: the confirmation has expired (a confirmation lasts 5 minutes).",
    );
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
    expect(await statusOf(shop.orgId, 2)).toBe("waiting_for_approval");
  });
});

describe("a second call, for a client without forms", () => {
  let manager: Caller;
  beforeEach(async () => {
    manager = await asking(shop.manager);
  });

  it("changes nothing on the first call, says what would happen, and acts on the second", async () => {
    const asked = await manager("cancel_purchase_order", { order_number: 1, reason: "Too much rice" });
    expect(asked.isError).toBe(true);
    // The first block is for the person, and the second one tells the model what to do next.
    expect(asked.texts).toHaveLength(2);
    expect(asked.texts[0]).toBe(
      'Not done yet: the user has to say yes first. This cancels purchase order 1 to "Karim Traders" for 13,000.00 PKR, ' +
        'which is waiting for approval. Reason: "Too much rice". It can\'t be undone.',
    );
    const confirmation = confirmationIn(asked);
    expect(asked.texts[1]).toBe(
      "Ask the user in this chat. Only after they say yes, call cancel_purchase_order again with the same arguments and " +
        `confirmation set to "${confirmation}", copied exactly. It is good for 5 minutes, for this call only.`,
    );
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");

    const done = await manager("cancel_purchase_order", { order_number: 1, reason: "Too much rice", confirmation });
    expect(done.isError, done.text).toBe(false);
    expect(await statusOf(shop.orgId, 1)).toBe("cancelled");
  });

  it("works once: the same confirmation, sent again, does nothing and doesn't say that nothing was changed", async () => {
    const args = { email: "once@example.com" };
    const confirmation = confirmationIn(await manager("invite_member", args))!;
    data(await manager("invite_member", { ...args, confirmation }));
    for (const again of [confirmation, confirmation.toUpperCase().replaceAll("-", "")]) {
      expect(refusal(await manager("invite_member", { ...args, confirmation: again })), again).toBe(
        "Not done again: this confirmation was used already, and each one works once. The earlier call may have done it, so look first. " +
          "To do it once more, call the tool again without a confirmation.",
      );
    }
    const made = await env.DB.prepare("SELECT count(*) AS n FROM invitation WHERE email = ?1").bind(args.email).first<{ n: number }>();
    expect(made?.n).toBe(1);
  });

  it("stays used after somebody has put things back", async () => {
    const raise = { approval_limit: "90000" };
    const confirmation = confirmationIn(await manager("update_company_settings", raise));
    data(await manager("update_company_settings", { ...raise, confirmation }));
    data(await manager("update_company_settings", { approval_limit: "0" }));
    expect(refusal(await manager("update_company_settings", { ...raise, confirmation }))).toContain("Not done again:");
    expect(data<{ approval_limit: string }>(await manager("get_company")).approval_limit).toBe("0.00");
  });

  it("is as short for a long call, so that a model copies it right, and says when one copied it wrong", async () => {
    const args = { order_number: 1, reason: "Too much rice, and no room. ".repeat(15).trim() };
    const confirmation = confirmationIn(await manager("cancel_purchase_order", args))!;
    expect(confirmation).toHaveLength(36);
    // One wrong digit in the check, which is the third group.
    const slip = confirmation.replace(/^(.{14})(.)/, (_, before: string, digit: string) => before + (digit === "0" ? "1" : "0"));
    expect(refusal(await manager("cancel_purchase_order", { ...args, confirmation: slip }))).toBe(
      `Not done: the confirmation was copied wrong or changed. ${NOTHING} ` +
        "Send it again exactly as it was given, or call cancel_purchase_order without one to start over.",
    );
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
    // The person has said yes already, so the right copy is enough. Capitals and missing hyphens are no mistake.
    data(await manager("cancel_purchase_order", { ...args, confirmation: confirmation.toUpperCase().replaceAll("-", "") }));
    expect(await statusOf(shop.orgId, 1)).toBe("cancelled");
  });

  it("refuses one made for another order, another tool, other words or another person", async () => {
    const confirmation = confirmationIn(await manager("cancel_purchase_order", { order_number: 1, reason: "No" }));
    const another = await asking(await personIn(shop.orgId, "manager"));
    for (const [caller, tool, args] of [
      [manager, "cancel_purchase_order", { order_number: 2, reason: "No" }],
      [manager, "cancel_purchase_order", { order_number: 1, reason: "Not now" }],
      [manager, "approve_purchase_order", { order_number: 1 }],
      [another, "cancel_purchase_order", { order_number: 1, reason: "No" }],
    ] as const) {
      expect(refusal(await caller(tool, { ...args, confirmation })), `${tool} ${JSON.stringify(args)}`).toContain(OTHER_CALL);
    }
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
    expect(await statusOf(shop.orgId, 2)).toBe("waiting_for_approval");
  });

  it("refuses one company's confirmation in another, for an order of the same number", async () => {
    const other = await shopWithOrders();
    const confirmation = confirmationIn(await manager("approve_purchase_order", { order_number: 1 }));
    expect(refusal(await (await asking(other.manager))("approve_purchase_order", { order_number: 1, confirmation }))).toContain(OTHER_CALL);
    expect(await statusOf(other.orgId, 1)).toBe("waiting_for_approval");
  });

  it("refuses an expired confirmation, and one that this server didn't make", async () => {
    const args = { order_number: 1 };
    const sent = async (confirmation: string) => refusal(await manager("approve_purchase_order", { ...args, confirmation }));
    // Both are sealed for this very call: with the server's own key but a second too old, and with another key.
    const binding = bindValue(shop.manager.identity, "approve_purchase_order", args);
    const now = Math.floor(Date.now() / 1000);
    expect(await sent(await sealShort(env.CONFIRM_STATE_KEY, binding, now - 1))).toContain(
      "Not done: the confirmation has expired (a confirmation lasts 5 minutes).",
    );
    expect(await sent(await sealShort("another key, as long as the server's own", binding, now + 300))).toContain("Not done: the confirmation was ");
    expect(await sent(crypto.randomUUID())).toContain("Not done: the confirmation was ");
    expect(await sent("yes")).toContain("Not done: the confirmation isn't a confirmation this server made.");
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
  });

  it("asks nobody about what can't be done, and checks again at the moment of doing it", async () => {
    const confirmation = confirmationIn(await manager("approve_purchase_order", { order_number: 1 }));
    // Somebody cancels the order while the first manager is still reading the question.
    const another = await callerFor(await personIn(shop.orgId, "manager"));
    data(await another("cancel_purchase_order", { order_number: 1, reason: "Ordered twice" }));
    const late = refusal(await manager("approve_purchase_order", { order_number: 1, confirmation }));
    expect(late).toBe(`Purchase order 1 is cancelled, so it can't be approved. ${NOTHING}`);
    expect(confirmationIn(await manager("approve_purchase_order", { order_number: 1 }))).toBeUndefined();
  });
});

describe("spending a confirmation", () => {
  it("is saved together with the change it allowed, or not at all", async () => {
    const id = crypto.randomUUID();
    const failing = inCompany(shop.orgId, async (db) => {
      await spend(db, id);
      throw new Error("the change failed");
    });
    await expect(failing).rejects.toThrow("the change failed");
    expect(await rowsOf(shop.orgId, "used_confirmations")).toBe(0);
    // So the call can be sent again, and then it counts.
    await inCompany(shop.orgId, (db) => spend(db, id));
    await expect(inCompany(shop.orgId, (db) => spend(db, id))).rejects.toBeInstanceOf(ConfirmationSpentError);
  });

  it("lets one of two calls through that arrive together", async () => {
    const manager = await asking(shop.manager);
    const args = { order_number: 1 };
    const confirmation = confirmationIn(await manager("approve_purchase_order", args));
    const both = await Promise.all([manager, await asking(shop.manager)].map((caller) => caller("approve_purchase_order", { ...args, confirmation })));
    expect(both.filter((answer) => !answer.isError)).toHaveLength(1);
    expect(await rowsOf(shop.orgId, "used_confirmations")).toBe(1);
  });

  it("forgets the ones that have expired, and only those", async () => {
    await asOwner((owner) =>
      owner.query(
        "INSERT INTO public.used_confirmations (org_id, confirmation_id, expires_at) VALUES ($1, gen_random_uuid(), now() - interval '1 minute'), ($1, gen_random_uuid(), now() + interval '1 minute')",
        [shop.orgId],
      ),
    );
    await inCompany(shop.orgId, (db) => spend(db, crypto.randomUUID()));
    expect(await rowsOf(shop.orgId, "used_confirmations")).toBe(2);
  });
});

describe("without the key that seals confirmations", () => {
  it("refuses every action that needs one, and leaves the others alone", async () => {
    const client = await connectClient("modern", { token: shop.manager.token, send: workerWith({ CONFIRM_STATE_KEY: "too short" }) });
    try {
      const refused = await callOnce(client, "approve_purchase_order", { order_number: 1 });
      expect(refusal(refused)).toBe("approve_purchase_order can't ask for a confirmation on this server yet, so nothing was changed.");
      data(await callOnce(client, "show_purchase_order", { order_number: 1 }));
    } finally {
      await client.close();
    }
    expect(await statusOf(shop.orgId, 1)).toBe("waiting_for_approval");
  });
});
