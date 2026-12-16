import { createRequestStateCodec } from "@modelcontextprotocol/server";
import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import worker from "../../src/index";
import { bindValue } from "../../src/security/confirm";
import type { UserState } from "../../src/state/user-state";
import { type Send, callOnce, confirmationIn, connectClient } from "../helpers/mcp-client";
import { type TasksClient, tasksClient } from "../helpers/tasks-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";
import type { TestPerson } from "../helpers/seed";

// Step 16, confirmations (spec.md US3, FR-003 to FR-005): a destructive tool asks the person first, with
// a form where the client declares forms and a two-call confirmation where it doesn't, and refuses a
// confirmation that is missing, changed, expired or made for another call, person or company.

const NOTHING_DONE = "Nothing was changed.";

/** A seeded person's email address (test/helpers/seed.ts). */
const emailOf = (someone: TestPerson) => `${someone.identity.userId}@stockroom.test`;

/** A company with an admin and two members the admin could remove. */
async function companyWithMembers() {
  const company = await newSharedCompany();
  const admin = await personIn(company.orgId, "admin");
  const first = await personIn(company.orgId, "member");
  const second = await personIn(company.orgId, "member");
  return { company, admin, first, second };
}

/** A raw client that declares forms (and not Tasks), as claude.ai does. */
function formClient(someone: TestPerson): Promise<TasksClient> {
  return tasksClient({ token: someone.token, withoutTasks: true });
}

/** Retries a call with the form's answer and the sealed state, as a client does after asking. */
function retry(client: TasksClient, name: string, args: Record<string, unknown>, answer: unknown, requestState?: unknown) {
  return client.request("tools/call", {
    name,
    arguments: args,
    inputResponses: { confirm: answer },
    ...(requestState === undefined ? {} : { requestState }),
  });
}

/** The text of a tool result in a raw answer. */
const textOf = (result: Record<string, unknown> | undefined) =>
  ((result?.content as { text?: string }[] | undefined) ?? []).map((block) => block.text ?? "").join("\n");

/** Whether `someone` can still list the company's orders, which a removed member can't. */
async function stillMember(someone: TestPerson): Promise<boolean> {
  const answer = await (await tasksClient({ token: someone.token, withoutTasks: true })).callTool("list_orders", {});
  return answer.status === 200 && answer.result !== undefined && answer.result.isError !== true;
}

describe("a form confirmation, for a client that declares forms", () => {
  it("asks before removing, removes after the typed word, and nothing before", async () => {
    const { admin, first } = await companyWithMembers();
    const client = await formClient(admin);
    const args = { email: emailOf(first) };

    const asked = await client.callTool("remove_member", args);
    expect(asked.result, asked.raw).toMatchObject({ resultType: "input_required", requestState: expect.any(String) });
    expect(JSON.stringify(asked.result?.inputRequests)).toContain("Type REMOVE to confirm.");
    expect(await stillMember(first)).toBe(true);

    const done = await retry(client, "remove_member", args, { action: "accept", content: { typed: " remove " } }, asked.result?.requestState);
    expect(done.result?.isError, done.raw).not.toBe(true);
    expect(textOf(done.result)).toContain("Removed ");
    expect(await stillMember(first)).toBe(false);
  });

  it("does nothing when the person declines or types another word", async () => {
    const { admin, first } = await companyWithMembers();
    const client = await formClient(admin);
    const args = { email: emailOf(first) };
    const asked = await client.callTool("remove_member", args);
    const state = asked.result?.requestState;

    const declined = await retry(client, "remove_member", args, { action: "decline" }, state);
    expect(textOf(declined.result)).toBe(`Not done: the person didn't confirm. ${NOTHING_DONE}`);
    const mistyped = await retry(client, "remove_member", args, { action: "accept", content: { typed: "DELETE" } }, state);
    expect(textOf(mistyped.result)).toBe(`Not done: the typed word didn't match REMOVE. ${NOTHING_DONE}`);
    expect(await stillMember(first)).toBe(true);
  });

  it("refuses an answer without the sealed state, or with a state made for another member", async () => {
    const { admin, first, second } = await companyWithMembers();
    const client = await formClient(admin);
    const asked = await client.callTool("remove_member", { email: emailOf(first) });
    const typed = { action: "accept", content: { typed: "REMOVE" } };

    const missing = await retry(client, "remove_member", { email: emailOf(first) }, typed);
    expect(textOf(missing.result)).toContain("Not done: the confirmation is missing.");
    const moved = await retry(client, "remove_member", { email: emailOf(second) }, typed, asked.result?.requestState);
    expect(textOf(moved.result)).toContain("Not done: the confirmation was made for a different call");
    expect(await stillMember(first)).toBe(true);
    expect(await stillMember(second)).toBe(true);
  });
});

describe("a two-call confirmation, for a client without forms", () => {
  it("answers the first call with what would happen and a confirmation, and acts on the second", async () => {
    const { admin, first } = await companyWithMembers();
    const client = await connectClient("modern", { token: admin.token });
    const args = { email: emailOf(first) };

    const asked = await callOnce(client, "remove_member", args);
    expect(asked.isError).toBe(true);
    expect(asked.text).toContain("Not done yet: this needs the person's confirmation. This removes ");
    expect(asked.text).toContain("Ask them. Only if they agree");
    const confirmation = confirmationIn(asked);
    expect(confirmation).toMatch(/^v1\./);
    expect(await stillMember(first)).toBe(true);

    const done = await callOnce(client, "remove_member", { ...args, confirmation });
    expect(done.isError, done.text).toBe(false);
    expect(await stillMember(first)).toBe(false);
  });

  it("does the thing once: the same confirmed call, sent again, changes nothing and says why", async () => {
    const { orgId } = await newSharedCompany();
    const client = await connectClient("modern", { token: (await personIn(orgId, "admin")).token });
    const args = { sales_threshold: "4321" };
    const confirmation = confirmationIn(await callOnce(client, "update_company_settings", args))!;
    const first = await callOnce(client, "update_company_settings", { ...args, confirmation });
    expect(first.isError, first.text).toBe(false);

    const again = await callOnce(client, "update_company_settings", { ...args, confirmation });
    expect(again.isError).toBe(true);
    // Not "nothing was changed": the first call did change it.
    expect(again.text).toBe(
      "Not done again: this confirmation was used already, and each one works once. The earlier call may have done it, so check that first. " +
        "To do it once more, call update_company_settings again without a confirmation.",
    );
    // Asking again gives another confirmation, which works.
    const next = confirmationIn(await callOnce(client, "update_company_settings", args))!;
    expect(next).not.toBe(confirmation);
    expect((await callOnce(client, "update_company_settings", { ...args, confirmation: next })).isError).toBe(false);
  });

  it("does nothing when the person's object can't say whether the confirmation was used", async () => {
    const { orgId } = await newSharedCompany();
    const { token } = await personIn(orgId, "admin");
    const args = { sales_threshold: "5432" };
    const confirmation = confirmationIn(await callOnce(await connectClient("modern", { token }), "update_company_settings", args))!;
    // The object counts the change, then can't be reached for the confirmation.
    const real = env.USER_STATE;
    const failing = {
      getByName: (name: string) => ({
        takeWriteSlot: () => real.getByName(name).takeWriteSlot(),
        useConfirmation: async () => {
          throw new Error("the object couldn't be reached");
        },
      }),
    } as unknown as DurableObjectNamespace<UserState>;
    const send: Send = (request) =>
      withEnv({ ...env, USER_STATE: failing }, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, createExecutionContext()),
      ) as Promise<Response>;
    const refused = await callOnce(await connectClient("modern", { token, send }), "update_company_settings", { ...args, confirmation });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^Not done: the confirmation couldn't be checked just now\. Nothing was changed\. Try again in a few seconds\. \(ref [0-9a-f-]{36}\)/);
    // It wasn't used up, so the same confirmation works once the object answers.
    const done = await callOnce(await connectClient("modern", { token }), "update_company_settings", { ...args, confirmation });
    expect(done.isError, done.text).toBe(false);
  });

  it("refuses a changed confirmation, one for other arguments, and one from another person", async () => {
    const { company, admin, first, second } = await companyWithMembers();
    const client = await connectClient("modern", { token: admin.token });
    const confirmation = confirmationIn(await callOnce(client, "remove_member", { email: emailOf(first) }))!;

    const [version, payload, mac] = confirmation.split(".");
    const changed = `${version}.${payload}.${mac![0] === "A" ? "B" : "A"}${mac!.slice(1)}`;
    const tampered = await callOnce(client, "remove_member", { email: emailOf(first), confirmation: changed });
    expect(tampered.text).toBe(
      `Not done: the confirmation has been changed. ${NOTHING_DONE} Call remove_member again without a confirmation to start over.`,
    );
    const otherMember = await callOnce(client, "remove_member", { email: emailOf(second), confirmation });
    expect(otherMember.text).toContain("Not done: the confirmation was made for a different call");

    const otherAdmin = await personIn(company.orgId, "admin");
    const borrowed = await callOnce(await connectClient("modern", { token: otherAdmin.token }), "remove_member", {
      email: emailOf(first),
      confirmation,
    });
    expect(borrowed.text).toContain("Not done: the confirmation was made for a different call");
    expect(await stillMember(first)).toBe(true);
    expect(await stillMember(second)).toBe(true);
  });

  it("refuses a confirmation from another company, or for another tool, with the same arguments", async () => {
    const one = await newSharedCompany();
    const two = await newSharedCompany();
    const args = { sales_threshold: "7777" };
    const adminOne = await connectClient("modern", { token: (await personIn(one.orgId, "admin")).token });
    const adminTwo = await connectClient("modern", { token: (await personIn(two.orgId, "admin")).token });
    const confirmation = confirmationIn(await callOnce(adminOne, "update_company_settings", args))!;

    const otherCompany = await callOnce(adminTwo, "update_company_settings", { ...args, confirmation });
    expect(otherCompany.text).toContain("Not done: the confirmation was made for a different call");
    const otherTool = await callOnce(adminOne, "update_company_playbook", { monthly_order_target: 40, confirmation });
    expect(otherTool.text).toContain("Not done: the confirmation was made for a different call");
  });

  it("refuses an expired confirmation and one this server didn't make", async () => {
    const company = await newSharedCompany();
    const admin = await personIn(company.orgId, "admin");
    const client = await connectClient("modern", { token: admin.token });
    const args = { sales_threshold: "8888" };
    // Sealed with the server's own key and this call's binding, but a one-second life.
    const shortLived = createRequestStateCodec<{ tool: string }>({
      key: env.CONFIRM_STATE_KEY,
      ttlSeconds: 1,
      bind: () => bindValue(admin.identity, "update_company_settings", args),
    });
    // The codec asks for the call's context when it binds; this binding doesn't read it.
    const sealed = await shortLived.mint({ tool: "update_company_settings" }, {} as never);
    await new Promise((resolve) => setTimeout(resolve, 2_100));

    const expired = await callOnce(client, "update_company_settings", { ...args, confirmation: sealed });
    expect(expired.text).toContain("Not done: the confirmation has expired (a confirmation lasts 5 minutes).");
    const forged = await callOnce(client, "update_company_settings", { ...args, confirmation: "v1.e30.AAAA" });
    expect(forged.isError).toBe(true);
    expect(forged.text).toContain("Not done: the confirmation ");
    const settings = await callOnce(client, "get_company_settings", {});
    expect(settings.text).not.toMatch(/8,?888/);
  });
});
