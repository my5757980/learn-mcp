import { describe, expect, it } from "vitest";
import {
  LOCAL_HYPERDRIVE_VARIABLE,
  hyperdriveCreateBody,
  hyperdriveEditBody,
  localConnectionString,
  newPassword,
  passwordStatement,
  replaceEnvLine,
  withoutPassword,
} from "../db/connector.ts";

// The pieces of `npm run db:connector` that touch no database and no file: the password, the statement that sets it, the
// addresses that carry it, and the .env line. The script itself only joins them up.

/** A made-up owner's address in Neon's shape. Its password must never reach the connector's. */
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

describe("the address for `npm run dev`", () => {
  it("is the connector role on the same database, through Neon's pooler, with TLS required", () => {
    const url = new URL(localConnectionString(OWNER_URL, "Pass_word-1"));
    expect([url.protocol, url.username, url.password, url.pathname]).toEqual(["postgresql:", "stockroom_app", "Pass_word-1", "/neondb"]);
    expect(url.hostname).toBe("ep-quiet-lake-a1b2c3d4-pooler.us-east-1.aws.neon.tech");
    expect([...url.searchParams]).toEqual([["sslmode", "require"]]);
  });

  it("goes through the pooler once, also when the owner's address does", () => {
    const pooled = OWNER_URL.replace("ep-quiet-lake-a1b2c3d4.", "ep-quiet-lake-a1b2c3d4-pooler.");
    expect(new URL(localConnectionString(pooled, "x")).hostname).toBe("ep-quiet-lake-a1b2c3d4-pooler.us-east-1.aws.neon.tech");
  });

  it("keeps a password with any character in it, and nothing of the owner's login", () => {
    const text = localConnectionString(OWNER_URL, "p@ss/w:rd");
    expect(decodeURIComponent(new URL(text).password)).toBe("p@ss/w:rd");
    expect(text).not.toContain("owner-Secret-9");
    expect(text).not.toContain("neondb_owner");
  });
});

describe("the .env line", () => {
  const NAME = LOCAL_HYPERDRIVE_VARIABLE;

  it("replaces the one that is there, and keeps every other line and comment", () => {
    const text = `# the owner\nDATABASE_OWNER_URL=postgresql://o\n# the binding\n${NAME}=old\nOTHER=1\n`;
    expect(replaceEnvLine(text, NAME, "new")).toBe(`# the owner\nDATABASE_OWNER_URL=postgresql://o\n# the binding\n${NAME}=new\nOTHER=1\n`);
  });

  it("comes at the end when there is none, also in a file without a last line break", () => {
    for (const text of ["DATABASE_OWNER_URL=postgresql://o\n", "DATABASE_OWNER_URL=postgresql://o"]) {
      expect(replaceEnvLine(text, NAME, "v")).toBe(`DATABASE_OWNER_URL=postgresql://o\n${NAME}=v\n`);
    }
  });

  it("leaves a line that only starts with the same name alone", () => {
    expect(replaceEnvLine(`${NAME}_OLD=keep\n`, NAME, "v")).toBe(`${NAME}_OLD=keep\n${NAME}=v\n`);
  });
});

describe("the Hyperdrive request", () => {
  it("connects straight to the database as the connector role, with query caching off", () => {
    expect(JSON.parse(hyperdriveCreateBody("learn-mcp-step-21", OWNER_URL, "Pass_word-3"))).toEqual({
      name: "learn-mcp-step-21",
      origin: {
        scheme: "postgres",
        host: "ep-quiet-lake-a1b2c3d4.us-east-1.aws.neon.tech",
        port: 5432,
        database: "neondb",
        user: "stockroom_app",
        password: "Pass_word-3",
      },
      caching: { disabled: true },
    });
  });

  it("never goes through Neon's pooler, because Hyperdrive pools the connections itself", () => {
    const pooled = OWNER_URL.replace("ep-quiet-lake-a1b2c3d4.", "ep-quiet-lake-a1b2c3d4-pooler.");
    expect(hyperdriveCreateBody("x", pooled, "p")).not.toContain("-pooler");
  });

  it("keeps caching off when it changes the password of one that exists", () => {
    const body = JSON.parse(hyperdriveEditBody(OWNER_URL, "Pass_word-4"));
    expect(body).toMatchObject({ origin: { user: "stockroom_app", password: "Pass_word-4" }, caching: { disabled: true } });
    expect(body).not.toHaveProperty("name");
  });

  it("is never shown with the password in it", () => {
    const body = hyperdriveCreateBody("x", OWNER_URL, "Pass_word-5");
    expect(withoutPassword(`cf failed on ${body}`, "Pass_word-5")).not.toContain("Pass_word-5");
  });
});
