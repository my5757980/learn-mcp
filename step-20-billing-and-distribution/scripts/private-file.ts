// Step 20: a file with secrets in it, for a tool that takes or keeps them only in a file, such as cf with
// several at once. It is in a new private folder, and the folder is removed when the tool ends, however it
// ends. Ctrl-C, or closing the window, stops Node without running a `finally`, so those are handled too.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** What stops a script from outside: Ctrl-C, a kill, and closing the window. */
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Makes a new private folder, gives its path to `use`, and then removes it with everything in it. */
export async function withPrivateFolder<T>(use: (folder: string) => Promise<T>): Promise<T> {
  const folder = mkdtempSync(join(tmpdir(), "stockroom-secrets-"));
  const remove = () => rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const stopped = () => {
    remove();
    process.exit(1);
  };
  for (const signal of STOP_SIGNALS) process.once(signal, stopped);
  try {
    return await use(folder);
  } finally {
    for (const signal of STOP_SIGNALS) process.removeListener(signal, stopped);
    remove();
  }
}

/** Puts `secrets` in a private file as JSON, gives the file's path to `use`, and then removes it. */
export function withPrivateFile<T>(secrets: object, use: (file: string) => Promise<T>): Promise<T> {
  return withPrivateFolder((folder) => {
    const file = join(folder, "secrets.json");
    writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
    return use(file);
  });
}
