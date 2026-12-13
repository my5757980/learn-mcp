// Step 18: runs the Cloudflare CLI (cf) from this step's node_modules, for the scripts that replaced
// Wrangler (specs/step-18-deploy-and-test/plan.md, decision 5). It starts Node on cf's own entry file
// with no shell, so no argument passes through a shell. The output is captured and returned, never
// shown here: the caller decides what to print, and masks it first, because an argument such as a
// Hyperdrive request body can hold a password. The owner connection strings the scripts load from
// .env files are left out of cf's environment, which never needs them.
import { spawn } from "node:child_process";

/** The entry file of the cf release this step's lockfile pins. */
const CF_ENTRY = "node_modules/cf/bin/cf";

/** A cf command that exited with an error; `output` is everything it printed, not yet masked. */
// The field is declared on its own line, because Node runs this file by stripping its types, and
// that can't turn a constructor parameter into a field.
export class CfError extends Error {
  readonly output: string;
  constructor(command: string, output: string, code: number | null) {
    super(`cf ${command} failed (exit ${code}).`);
    this.output = output;
  }
}

/** cf's environment: this process's, without the owner connection strings, and with telemetry off. */
function cfEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CF_SEND_TELEMETRY: "false" };
  for (const [name, value] of Object.entries(process.env)) {
    if (name.endsWith("_OWNER_URL") || name.startsWith("CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING")) continue;
    env[name] = value;
  }
  return env;
}

/**
 * Runs `cf <args>` and resolves with its output. With `show`, cf prints straight to this terminal
 * instead (for a deploy or a migration the person watches), and the output is not captured.
 */
export function runCf(args: string[], options: { show?: boolean } = {}): Promise<string> {
  // Only the first two words name the command in errors: a later argument can hold a password.
  const command = args.slice(0, 2).join(" ");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CF_ENTRY, ...args], {
      stdio: options.show ? "inherit" : ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: cfEnvironment(),
    });
    let output = "";
    child.stdout?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.stderr?.on("data", (chunk: Buffer) => (output += chunk.toString()));
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve(output) : reject(new CfError(command, output, code))));
  });
}

/** The first JSON value in cf's output (cf prints JSON for API commands), or undefined. */
export function jsonIn(output: string): unknown {
  const start = output.search(/[[{]/);
  if (start < 0) return undefined;
  try {
    return JSON.parse(output.slice(start));
  } catch {
    return undefined;
  }
}

/**
 * The arguments after `npm run <script> --`. On Windows npm hands them to cmd.exe escaped with `^`
 * inside quotes, where the carets stay in (a release message arrived as "^v1.0.1:^ rehearsal^ ..."),
 * so they are removed; no argument of these scripts ever needs one.
 */
export function scriptArgs(): string[] {
  return process.argv.slice(2).map((arg) => arg.replaceAll("^", ""));
}
