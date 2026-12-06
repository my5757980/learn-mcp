import { describe, expect, it } from "vitest";
import { localConnectionString, newPassword, passwordStatement, replaceEnvLine } from "../db/connector.ts";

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
