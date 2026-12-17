import { vi } from "vitest";
import { asOwner } from "./pg";

// What the server wrote down: its log lines, and the rows of its audit log.

/** Everything written to the console from now on. `restore` puts the real console back. */
export interface Logs {
  /** Every line, as text. */
  text(): string;
  /** The lines that are JSON objects, as the Worker writes its own. */
  lines(): Record<string, unknown>[];
  restore(): void;
}

/** Collects what is written to the console, and keeps it off the screen. */
export function watchLogs(): Logs {
  const written: string[] = [];
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      written.push(parts.map((part) => (typeof part === "string" ? part : (JSON.stringify(part) ?? String(part)))).join(" "));
    }),
  );
  return {
    text: () => written.join("\n"),
    lines: () =>
      written.flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as unknown;
          return typeof parsed === "object" && parsed !== null ? [parsed as Record<string, unknown>] : [];
        } catch {
          return [];
        }
      }),
    restore: () => {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

/** One row of the audit log. */
export interface AuditRow extends Record<string, unknown> {
  tool: string;
  outcome: string;
  request_id: string;
  duration_ms: number;
}

/** The audit rows of one person in one company, oldest first, with every column the table has. */
export async function auditRows(orgId: string, userId: string): Promise<AuditRow[]> {
  return asOwner(async (owner) => {
    const { rows } = await owner.query<AuditRow>("SELECT * FROM public.audit_log WHERE org_id = $1 AND user_id = $2 ORDER BY at, entry_id", [
      orgId,
      userId,
    ]);
    return rows;
  });
}
