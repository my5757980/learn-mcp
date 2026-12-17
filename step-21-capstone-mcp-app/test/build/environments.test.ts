// Staging and production share nothing with each other, with this computer, or with the bootcamp's earlier servers in the
// same account. Each mode of cloudflare.config.ts binds only what environments.ts names for it, and the secrets are
// declared in every mode without a value.
import { describe, expect, it } from "vitest";
import { ENVIRONMENTS, type Environment, LOCAL, NOT_CREATED, deployedEnvironment } from "../../environments.ts";
import { MAX_RETRIES, retryDelay } from "../../src/imports/retry.ts";
import { MAX_CALLS_PER_MINUTE, MAX_CHANGES_PER_MINUTE } from "../../src/shared/call-limits.ts";
import { queueNames } from "../../src/shared/resource-names.ts";
import { MODES, type Mode, WORKERS, workerFor } from "./config.ts";

const DEPLOYED = Object.entries(ENVIRONMENTS);
const ALL: [string, Environment][] = [...DEPLOYED, ["local", LOCAL]];

/** Every name and ID that one environment owns. */
function ownedBy(environment: Environment): string[] {
  return [
    environment.workerName,
    ...Object.values(queueNames(environment.workerName)),
    environment.betterAuthUrl,
    environment.d1.name,
    environment.d1.id,
    environment.hyperdrive,
    environment.limits.calls,
    environment.limits.changes,
    environment.neonBranch,
  ];
}

describe("the environments", () => {
  it("share no name or ID", () => {
    const seen = new Map<string, string>();
    for (const [label, environment] of ALL) {
      // Once per environment: on this computer a name doubles as its ID, which shares nothing.
      for (const value of new Set(ownedBy(environment))) {
        if (value === NOT_CREATED) continue;
        expect(seen.get(value), `${value} is in ${seen.get(value)} and in ${label}`).toBeUndefined();
        seen.set(value, label);
      }
    }
  });

  it("use nothing that belongs to an earlier server in the account", () => {
    for (const [label, environment] of ALL) {
      expect(environment.workerName, label).toMatch(/^learn-mcp-step-21(-staging|-dev)?$/);
      expect(environment.d1.name, label).toBe(`${environment.workerName}-auth`);
      // The earlier servers counted calls in 1001 to 2099.
      for (const namespace of Object.values(environment.limits)) expect(Number(namespace), label).toBeGreaterThanOrEqual(2100);
    }
  });

  it("are reached at their own Worker's address, over HTTPS", () => {
    for (const [label, environment] of DEPLOYED) {
      expect(environment.betterAuthUrl, label).toBe(`https://${environment.workerName}.yaseen-fde4.workers.dev`);
    }
  });

  it("are named exactly, so a typo in a script can't reach one", () => {
    expect(deployedEnvironment("staging")).toBe(ENVIRONMENTS.staging);
    for (const mode of ["prod", "Production", "development", undefined]) {
      expect(() => deployedEnvironment(mode)).toThrow(`Unknown mode "${mode}": use staging or production.`);
    }
  });
});

const ENVIRONMENT_OF: Record<Mode, Environment> = { test: LOCAL, ...ENVIRONMENTS };

describe.each(MODES)("cloudflare.config.ts in %s mode", (mode) => {
  const worker = WORKERS[mode];
  const environment = ENVIRONMENT_OF[mode];

  it("binds its own environment's resources, and nothing else", () => {
    expect(worker.name).toBe(environment.workerName);
    const { HYPERDRIVE, ...others } = worker.env;
    expect(others).toEqual({
      WORKER_NAME: { type: "text", value: environment.workerName },
      BETTER_AUTH_URL: { type: "text", value: environment.betterAuthUrl },
      BETTER_AUTH_SECRET: { type: "secret" },
      CONFIRM_STATE_KEY: { type: "secret" },
      DB: { type: "d1", name: environment.d1.name, id: environment.d1.id },
      IMPORTS: { type: "queue", name: `${environment.workerName}-imports` },
      CALL_LIMIT: { type: "rate-limit", namespace: environment.limits.calls, simple: { limit: MAX_CALLS_PER_MINUTE, period: 60 } },
      CHANGE_LIMIT: { type: "rate-limit", namespace: environment.limits.changes, simple: { limit: MAX_CHANGES_PER_MINUTE, period: 60 } },
    });
    expect(HYPERDRIVE).toMatchObject({ type: "hyperdrive", id: environment.hyperdrive });
    // Only the local modes have an address in their configuration. A deployed one has the ID and nothing more.
    if (mode !== "test") expect(HYPERDRIVE).toEqual({ type: "hyperdrive", id: environment.hyperdrive });
  });

  it("works through its own queue one piece at a time, and gives up on a piece after four tries", () => {
    const { imports, importsDlq } = queueNames(environment.workerName);
    const each = { type: "queue", maxBatchSize: 1, maxBatchTimeout: 0, maxConcurrency: 1, maxRetries: MAX_RETRIES };
    expect(worker.triggers).toEqual([
      { ...each, name: imports, deadLetterQueue: importsDlq },
      { ...each, name: importsDlq },
    ]);
    expect(MAX_RETRIES).toBe(3);
    // Waits long enough for a database that restarts, and all of them together well within the day a message is kept.
    expect([1, 2, 3, 4].map(retryDelay)).toEqual([30, 120, 300, 300]);
  });

  it("runs src/index.ts, with logs and traces, on the same runtime as the other modes", () => {
    expect(worker.entrypoint.replaceAll("\\", "/").endsWith("/src/index.ts")).toBe(true);
    expect(worker.observability).toEqual({ enabled: true, traces: { enabled: true } });
    expect(worker.compatibilityDate).toBe("2026-12-17");
  });

  it("runs next to its databases when it is deployed", () => {
    // Connecting an app makes some 25 sign-in database calls, one after the other, and Claude waits 10 seconds for it.
    expect(worker.placement).toEqual(mode === "test" ? undefined : { region: "aws:us-east-1" });
  });
});

describe("a mode that cloudflare.config.ts doesn't know", () => {
  it("throws, so a typo in --mode can't deploy anywhere", async () => {
    await expect(workerFor("prod")).rejects.toThrow('Unknown mode "prod"');
  });

  it("is the local one when a command passes none, as `cf d1 list` does", async () => {
    expect((await workerFor(undefined)).name).toBe(LOCAL.workerName);
  });
});
