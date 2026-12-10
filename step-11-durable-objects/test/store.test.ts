import { describe, expect, it } from "vitest";
import { replaceDocument } from "../src/retrieval/store";
import { testEmbedding } from "../src/retrieval/test-embedder";
import { asCompany } from "./fixtures/policies";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// replaceDocument (src/retrieval/store.ts; data-model.md): a document is replaced whole. Found in the
// end-of-step review (T053): two replaces of the same document at the same moment, such as a client
// retrying a slow add_policy_document, must wait for each other, so the later one wins whole and
// neither fails.

const rules = (texts: string[]) => texts.map((content, i) => ({ line: i + 2, content }));
const vectorsFor = (passages: { content: string }[]) => passages.map((p) => testEmbedding(p.content));

describe("replacing a policy document", () => {
  it("makes a second replace of the same document wait, then win whole, without failing", async () => {
    const orgId = uniqueOrgId("race-doc");
    const first = await ownerClient();
    const second = await ownerClient();
    try {
      const old = rules(["1. The old rule."]);
      await asCompany(first, orgId, (db) => replaceDocument(db, "returns", "Returns", old, vectorsFor(old)));

      const versionA = rules(["1. Version A, rule one.", "2. Version A, rule two.", "3. Version A, rule three."]);
      const versionB = rules(["1. Version B, rule one.", "2. Version B, rule two."]);
      let laterReplace: Promise<unknown> = Promise.resolve();
      await asCompany(first, orgId, async (db) => {
        await replaceDocument(db, "returns", "Returns A", versionA, vectorsFor(versionA));
        // B starts while A's transaction is still open, and has to wait for it.
        laterReplace = asCompany(second, orgId, (db2) =>
          replaceDocument(db2, "returns", "Returns B", versionB, vectorsFor(versionB)),
        );
        await new Promise((resolve) => setTimeout(resolve, 500));
      });

      expect(await laterReplace).toEqual({ passages: 2, replaced: true, previousPassages: 3 });
      const passages = await first.query(
        "SELECT line, content FROM public.policy_passages WHERE org_id = $1 AND document_id = 'returns' ORDER BY line",
        [orgId],
      );
      expect(passages.rows).toEqual(versionB.map(({ line, content }) => ({ line, content })));
      const documents = await first.query(
        "SELECT title FROM public.policy_documents WHERE org_id = $1 AND document_id = 'returns'",
        [orgId],
      );
      expect(documents.rows).toEqual([{ title: "Returns B" }]);
    } finally {
      await first.end();
      await second.end();
    }
  });
});
