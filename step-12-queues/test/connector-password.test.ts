import { describe, expect, it } from "vitest";
import {
  LOCAL_HYPERDRIVE_VARIABLE,
  LOCAL_SAFFRON_VARIABLE,
  TENANT_TARGETS,
  hyperdriveCreateArgs,
  hyperdriveIdIn,
  hyperdriveUpdateArgs,
  localConnectionString,
  newPassword,
  passwordStatement,
  replaceEnvLine,
  withLocalLines,
  withoutPassword,
} from "../db/connector.ts";

// The pieces of `npm run db:connector` that don't touch a database or a file (FR-008;
// contracts/db-scripts.md): the password, the statement that sets it, the local connection string
// and the .env line. The script itself only joins them up.

/** A made-up owner URL in Neon's shape. Its password must never reach the connector's string. */
const OWNER_URL =
  "postgresql://neondb_owner:owner-Secret-9@ep-quiet-lake-a1b2c3d4.us-east-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require";

describe("newPassword", () => {
  it("gives 43 base64url characters (32 random bytes), different every time", () => {
    const first = newPassword();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newPassword()).not.toBe(first);
  });
});

describe("passwordStatement", () => {
  it("gives the role a login and the password, as an escaped literal", () => {
    expect(passwordStatement("abc")).toBe("ALTER ROLE stockroom_app LOGIN PASSWORD 'abc'");
    // ALTER ROLE takes no $1 parameters, so a quote must be doubled to stay inside the literal.
    expect(passwordStatement("a'b")).toBe("ALTER ROLE stockroom_app LOGIN PASSWORD 'a''b'");
  });
});

describe("localConnectionString", () => {
  it("is the connector role on the same database, through Neon's pooler, with TLS required", () => {
    const url = new URL(localConnectionString(OWNER_URL, "Pass_word-1"));
    expect(url.protocol).toBe("postgresql:");
    expect(url.username).toBe("stockroom_app");
    expect(url.password).toBe("Pass_word-1");
    expect(url.hostname).toBe("ep-quiet-lake-a1b2c3d4-pooler.us-east-1.aws.neon.tech");
    expect(url.pathname).toBe("/neondb");
    expect([...url.searchParams]).toEqual([["sslmode", "require"]]);
  });

  it("adds -pooler once, even to a host that has it already", () => {
    const pooled = OWNER_URL.replace("ep-quiet-lake-a1b2c3d4.", "ep-quiet-lake-a1b2c3d4-pooler.");
    expect(new URL(localConnectionString(pooled, "x")).hostname).toBe(
      "ep-quiet-lake-a1b2c3d4-pooler.us-east-1.aws.neon.tech",
    );
  });

  it("percent-encodes the password, and never carries the owner's", () => {
    const text = localConnectionString(OWNER_URL, "p@ss/w:rd");
    expect(new URL(text).password).toBe("p%40ss%2Fw%3Ard");
    expect(decodeURIComponent(new URL(text).password)).toBe("p@ss/w:rd");
    expect(text).not.toContain("owner-Secret-9");
    expect(text).not.toContain("neondb_owner");
  });
});

describe("replaceEnvLine", () => {
  const NAME = "CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE";

  it("replaces only that line, and keeps every other line and comment", () => {
    const text = `# the owner\nDATABASE_OWNER_URL=postgresql://o\n# the binding\n${NAME}=old\nOTHER=1\n`;
    expect(replaceEnvLine(text, NAME, "new")).toBe(
      `# the owner\nDATABASE_OWNER_URL=postgresql://o\n# the binding\n${NAME}=new\nOTHER=1\n`,
    );
  });

  it("adds the line at the end when it is missing", () => {
    expect(replaceEnvLine("DATABASE_OWNER_URL=postgresql://o\n", NAME, "v")).toBe(
      `DATABASE_OWNER_URL=postgresql://o\n${NAME}=v\n`,
    );
    expect(replaceEnvLine("DATABASE_OWNER_URL=postgresql://o", NAME, "v")).toBe(
      `DATABASE_OWNER_URL=postgresql://o\n${NAME}=v\n`,
    );
  });

  it("leaves a line that only starts with the same name alone", () => {
    expect(replaceEnvLine(`${NAME}_OLD=keep\n`, NAME, "v")).toBe(`${NAME}_OLD=keep\n${NAME}=v\n`);
  });
});

// Step 07: one password for every tenant database (contracts/db-scripts.md, research R8). The
// connector role belongs to the Neon branch, so the shared database and tenant_saffron share it.
describe("every tenant database", () => {
  const SAFFRON_URL = OWNER_URL.replace("/neondb?", "/tenant_saffron?");
  const owners = { DATABASE_OWNER_URL: OWNER_URL, SAFFRON_DATABASE_OWNER_URL: SAFFRON_URL };

  it("are the shared database first, then tenant_saffron, each with its own binding and configuration", () => {
    expect(TENANT_TARGETS.map((target) => [target.binding, target.configName, target.localVariable])).toEqual([
      ["HYPERDRIVE", "learn-mcp-step-12", LOCAL_HYPERDRIVE_VARIABLE],
      ["HYPERDRIVE_SAFFRON", "learn-mcp-step-12-saffron", LOCAL_SAFFRON_VARIABLE],
    ]);
  });

  it("get both local lines, with the same password, replacing older ones and keeping everything else", () => {
    const text = `# owners\nDATABASE_OWNER_URL=x\n${LOCAL_SAFFRON_VARIABLE}=old-saffron\n${LOCAL_HYPERDRIVE_VARIABLE}=old\n`;
    const written = withLocalLines(text, owners, "Pass_word-2");
    const lines = written.trimEnd().split("\n");
    expect(lines.slice(0, 2)).toEqual(["# owners", "DATABASE_OWNER_URL=x"]);
    const value = (name: string) => lines.find((line) => line.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
    const shared = new URL(value(LOCAL_HYPERDRIVE_VARIABLE));
    const saffron = new URL(value(LOCAL_SAFFRON_VARIABLE));
    expect([shared.pathname, saffron.pathname]).toEqual(["/neondb", "/tenant_saffron"]);
    expect([shared.password, saffron.password]).toEqual(["Pass_word-2", "Pass_word-2"]);
    expect(lines.filter((line) => line.startsWith("CLOUDFLARE_"))).toHaveLength(2);
    expect(written).not.toContain("old");
    expect(written).not.toContain("owner-Secret-9");
  });

  it("each get a Hyperdrive configuration on its own database, with caching off", () => {
    for (const [target, url, database] of [
      [TENANT_TARGETS[0], OWNER_URL, "neondb"],
      [TENANT_TARGETS[1], SAFFRON_URL, "tenant_saffron"],
    ] as const) {
      const args = hyperdriveCreateArgs(target.configName, url, "Pass_word-3");
      expect(args.slice(0, 3)).toEqual(["hyperdrive", "create", target.configName]);
      expect(args[args.indexOf("--database") + 1]).toBe(database);
      expect(args[args.indexOf("--origin-host") + 1]).toBe("ep-quiet-lake-a1b2c3d4.us-east-1.aws.neon.tech");
      expect(args[args.indexOf("--origin-user") + 1]).toBe("stockroom_app");
      expect(args.filter((arg) => arg === "--caching-disabled")).toHaveLength(1);
      expect(args.join(" ")).not.toContain("owner-Secret-9");
      expect(args).toContain("--origin-password=Pass_word-3");
    }
    expect(hyperdriveUpdateArgs("a".repeat(32), "Pass_word-3")).toEqual([
      "hyperdrive",
      "update",
      "a".repeat(32),
      "--origin-password=Pass_word-3",
      "--caching-disabled",
    ]);
  });

  it("keep a password that starts with - inside its own argument, so Wrangler can't read it as flags", () => {
    const create = hyperdriveCreateArgs(TENANT_TARGETS[0].configName, OWNER_URL, "-Pass_word-3");
    const update = hyperdriveUpdateArgs("a".repeat(32), "-Pass_word-3");
    for (const args of [create, update]) {
      expect(args).toContain("--origin-password=-Pass_word-3");
      expect(args).not.toContain("-Pass_word-3");
      expect(args).not.toContain("--origin-password");
    }
  });

  it("are found in wrangler.jsonc by binding, so HYPERDRIVE never picks up HYPERDRIVE_SAFFRON's ID", () => {
    const config = `"hyperdrive": [
      { "binding": "HYPERDRIVE_SAFFRON", "id": "${"b".repeat(32)}" },
      { "binding": "HYPERDRIVE", "id": "${"a".repeat(32)}" }
    ]`;
    expect(hyperdriveIdIn(config, "HYPERDRIVE")).toBe("a".repeat(32));
    expect(hyperdriveIdIn(config, "HYPERDRIVE_SAFFRON")).toBe("b".repeat(32));
    expect(hyperdriveIdIn(config, "HYPERDRIVE_OTHER")).toBeUndefined();
  });

  it("never show the password in what is printed", () => {
    const output = "Error: password authentication failed for Pass_word-4 (Pass_word-4)";
    expect(withoutPassword(output, "Pass_word-4")).toBe("Error: password authentication failed for *** (***)");
  });
});
