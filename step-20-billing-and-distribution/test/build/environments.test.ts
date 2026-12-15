// Step 18: dev, staging and production share nothing (specs/step-18-deploy-and-test/spec.md, US1 and
// FR-002 to FR-004), in Node. Step 20 has dev and production only, and reuses nothing of steps 17 to
// 19's. Each mode of cloudflare.config.ts must bind only its own environment's resources from
// environments.ts, no name or ID may appear in two environments or come from an earlier step,
// and the secrets are declared in every mode but never given a value in the config.
import { describe, expect, it } from "vitest";
import { ENVIRONMENTS, type Environment, LOCAL, NOT_CREATED } from "../../environments.ts";
import { MODES, WORKERS, workerFor } from "./config.ts";

const deployed = Object.entries(ENVIRONMENTS) as ["production", Environment][];
const all: [string, Environment][] = [...deployed, ["local", LOCAL]];

/** Every name and ID one environment owns. */
function ownedBy(environment: Environment): string[] {
  return [
    environment.workerName,
    environment.betterAuthUrl,
    environment.d1.name,
    environment.d1.id,
    environment.cache.name,
    environment.cache.id,
    environment.hyperdrive.shared,
    environment.hyperdrive.saffron,
    environment.callLimitNamespace,
    environment.neonBranch,
  ];
}

describe("the environments in environments.ts", () => {
  it("share no name or ID between dev and production", () => {
    const seen = new Map<string, string>();
    for (const [label, environment] of all) {
      // Once per environment: locally a name doubles as its ID, which is no sharing.
      for (const value of new Set(ownedBy(environment))) {
        if (value === NOT_CREATED) continue;
        expect(seen.get(value), `${value} is in ${seen.get(value)} and ${label}`).toBeUndefined();
        seen.set(value, label);
      }
    }
  });

  it("reuse nothing of steps 17 to 19's", () => {
    for (const [, environment] of all) {
      for (const value of ownedBy(environment)) expect(value).not.toMatch(/step-1[789]|[123]01[789]/);
    }
  });

  it("have every deployed resource created, so no deploy can reach a missing or shared one", () => {
    for (const [label, environment] of deployed) {
      expect(ownedBy(environment).filter((value) => value === NOT_CREATED), label).toEqual([]);
    }
  });

  it("serve production over HTTPS on its own Worker's address", () => {
    for (const [, environment] of deployed) {
      expect(environment.betterAuthUrl).toBe(`https://${environment.workerName}.yaseen-fde4.workers.dev`);
    }
  });
});

describe.each(MODES)("cloudflare.config.ts, %s mode", (mode) => {
  const worker = WORKERS[mode];
  const environment = mode === "production" ? ENVIRONMENTS[mode] : LOCAL;

  it("binds only its own environment's resources", () => {
    expect(worker.name).toBe(environment.workerName);
    expect(worker.env.BETTER_AUTH_URL).toEqual({ type: "text", value: environment.betterAuthUrl });
    expect(worker.env.DB).toEqual({ type: "d1", name: environment.d1.name, id: environment.d1.id });
    expect(worker.env.CACHE).toEqual({ type: "kv", id: environment.cache.id });
    expect(worker.env.HYPERDRIVE).toMatchObject({ type: "hyperdrive", id: environment.hyperdrive.shared });
    expect(worker.env.HYPERDRIVE_SAFFRON).toMatchObject({ type: "hyperdrive", id: environment.hyperdrive.saffron });
    expect(worker.env.CALL_LIMIT).toEqual({
      type: "rate-limit",
      namespace: environment.callLimitNamespace,
      simple: { limit: 120, period: 60 },
    });
    expect(worker.env.USER_STATE).toEqual({ type: "durable-object", worker: environment.workerName, exportName: "UserState" });
  });

  it("declares both secrets without a value, and no other binding holds text but the URL and the name", () => {
    expect(worker.env.BETTER_AUTH_SECRET).toEqual({ type: "secret" });
    expect(worker.env.CONFIRM_STATE_KEY).toEqual({ type: "secret" });
    const texts = Object.entries(worker.env).filter(([, binding]) => binding.type === "text");
    expect(texts.map(([name]) => name).sort()).toEqual(["BETTER_AUTH_URL", "WORKER_NAME"]);
  });

  it("runs src/index.ts, the module that exports the Durable Object and the Workflow", () => {
    expect(worker.entrypoint.replaceAll("\\", "/").endsWith("/src/index.ts")).toBe(true);
  });

  it("keeps logs and traces on, and the same compatibility date, in every mode", () => {
    expect(worker.observability).toEqual({ enabled: true, traces: { enabled: true } });
    expect(worker.compatibilityDate).toBe(WORKERS.production.compatibilityDate);
  });

  it("gives deployed modes no local connection string", () => {
    if (mode !== "production") return;
    expect(worker.env.HYPERDRIVE).toEqual({ type: "hyperdrive", id: environment.hyperdrive.shared });
    expect(worker.env.HYPERDRIVE_SAFFRON).toEqual({ type: "hyperdrive", id: environment.hyperdrive.saffron });
  });
});

describe("a mode cloudflare.config.ts doesn't know", () => {
  it("throws, so a typo in --mode can't deploy anywhere", async () => {
    await expect(workerFor("prod")).rejects.toThrow('Unknown mode "prod"');
  });

  it("gets the local configuration when a command passes no mode (API commands, such as cf d1 list)", async () => {
    expect((await workerFor(undefined)).name).toBe(LOCAL.workerName);
  });
});
