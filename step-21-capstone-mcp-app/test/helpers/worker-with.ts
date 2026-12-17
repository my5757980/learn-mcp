/// <reference types="@cloudflare/vitest-plugin/types" />
import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import worker from "../../src/index";
import type { Send } from "./mcp-client";

/**
 * Sends requests to the Worker with some of its bindings replaced, as when a database can't be reached or a secret was
 * never set. Most code reads its bindings from the env of cloudflare:workers, so each request runs with that one
 * replaced as well.
 */
export function workerWith(changed: Partial<Cloudflare.Env>): Send {
  const replaced = { ...env, ...changed };
  return (request) =>
    withEnv(replaced, () =>
      worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), replaced, createExecutionContext()),
    ) as Promise<Response>;
}

/** A password that only a broken address holds, so a test can prove that it never leaks. */
export const PASSWORD = "not-a-real-password-7Qx";

/** The test database's address as the connector role, with a closed port or an unknown user. */
export function brokenHyperdrive(broken: "closed port" | "unknown user"): Hyperdrive {
  const url = new URL(env.HYPERDRIVE.connectionString);
  url.password = PASSWORD;
  if (broken === "closed port") url.port = "1";
  else url.username = "nobody_here";
  // The Worker reads nothing of the binding but its address.
  return { connectionString: url.toString() } as Hyperdrive;
}
