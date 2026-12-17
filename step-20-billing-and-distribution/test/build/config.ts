// Step 18: cloudflare.config.ts evaluated for each mode, in Node, for the build tests
// (specs/step-18-deploy-and-test/plan.md, decision 2). It goes through Cloudflare's own loader,
// loadAndParseConfig, so the tests read exactly what cf builds and deploys: the loader handles the
// config's `cf-worker` import of src/index.ts without running it, and validates the result. Each mode
// returns one complete configuration, so every check runs against every mode, and a mode that drifts
// from the others fails on its own.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAndParseConfig } from "@cloudflare/config";

// A string path, not a URL: this file is typed with both the Workers and the Node URL, which differ.
const CONFIG_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "cloudflare.config.ts");

/**
 * The modes the build tests evaluate: the tests' own local one and the two that deploy. Development
 * is left out on purpose: it is the same local configuration as test, plus the dev connection strings
 * from .env, which hold a password and must never appear in a test's output.
 */
export const MODES = ["test", "production"] as const;
export type Mode = (typeof MODES)[number];

/** A binding, trigger or export as the config describes it: its type and its options. */
export interface Entry {
  type: string;
  [option: string]: unknown;
}

/** The parts of one mode's Worker configuration the build tests read. */
export interface WorkerConfig {
  name: string;
  compatibilityDate: string;
  entrypoint: string;
  observability: unknown;
  placement?: unknown;
  triggers: Entry[];
  env: Record<string, Entry>;
  exports: Record<string, Entry>;
}

/** The Worker configuration cf builds for `mode` (any string, so a test can try a wrong one). */
export async function workerFor(mode: string | undefined): Promise<WorkerConfig> {
  const { config } = await loadAndParseConfig(CONFIG_PATH, { mode, isPreview: false });
  // The parsed type covers every option cf knows; the tests read only the parts named above.
  return config.worker as unknown as WorkerConfig;
}

/** Every mode's Worker configuration, evaluated once, for describe.each. */
export const WORKERS: Record<Mode, WorkerConfig> = Object.fromEntries(
  await Promise.all(MODES.map(async (mode) => [mode, await workerFor(mode)] as const)),
) as Record<Mode, WorkerConfig>;

/** The queue consumer triggers of one configuration, by queue name. */
export function consumersOf(worker: WorkerConfig): Map<string, Entry> {
  return new Map(worker.triggers.filter((trigger) => trigger.type === "queue").map((trigger) => [String(trigger.name), trigger]));
}

/** The bindings of one type, by binding name. */
export function bindingsOf(worker: WorkerConfig, type: string): Record<string, Entry> {
  return Object.fromEntries(Object.entries(worker.env).filter(([, binding]) => binding.type === type));
}
