import assert from "node:assert/strict";
import { test } from "node:test";
import { review } from "../lib/review";
import { chunk, extract } from "../lib/pipeline";
import { models } from "../lib/models";
import { processingMode, retentionHours } from "../lib/config";
import type { Rule, Hit } from "../lib/contracts";
import { pdf } from "./pdf";

const rule: Rule = {
  id: "alpha",
  title: "Synthetic comparison",
  field: "Widget A",
  operator: "gt",
  threshold: "0.02",
  other_field: null,
  year: 2099,
  org_id: "org",
  approved: true,
  severity: "Low",
  chunk_id: "abc",
  query: "violet widgets",
};
const hit: Hit = {
  id: "abc",
  version_id: "v1",
  score: 0.98,
  text: rule.query,
  location: "Page 1",
  fingerprint: "x",
};
const cases = [
  ["0.0200000000000000001", 1, 1],
  ["0.02", 1, 0],
  ["unknown", 0, 0],
] as const;
test("no provider access when disabled or in tests", () => {
  process.env.PROCESSING_MODE = "approved";
  process.env.ALLOW_PAID_CALLS = "true";
  process.env.OPENAI_API_KEY = "stub";
  process.env.CLIENT_GUIDANCE_APPROVED =
    process.env.RULES_VALIDATED =
    process.env.DATA_PROCESSING_APPROVED =
      "true";
  assert.equal(processingMode(), "disabled");
  assert.throws(() => models(async () => {}));
  delete process.env.REPORT_RETENTION_HOURS;
  assert.equal(retentionHours(), 24);
  process.env.REPORT_RETENTION_HOURS = "8";
  assert.equal(retentionHours(), 8);
});
test("anonymised synthetic PDFs to mocked embeddings, ranked evidence and exact citations", async () => {
  process.env.PROCESSING_MODE = "synthetic";
  const ai = models(async () => {});
  const [source] = chunk(await extract(pdf([rule.query]), "pdf"));
  const vectors = await Promise.all(
    [source.text, "unrelated", rule.query].map(ai.embed),
  );
  const similarity = (i: number) =>
    vectors[i].reduce((sum, n, j) => sum + n * vectors[2][j], 0) / 2;
  const hits = [
    { ...hit, ...source, score: similarity(0) },
    { ...hit, id: "other", text: "unrelated", score: similarity(1) },
  ];
  for (const [value, checked, count] of cases) {
    const blocks = await extract(
      pdf(["Tax Year: 2099", "Widget A: " + value]),
      "pdf",
    );
    const output = await review(
      blocks,
      [rule],
      0.9,
      async () => hits,
      ai.explain,
    );
    assert.equal(output.checked, checked);
    assert.equal(output.findings.length, count);
    if (count)
      assert.deepEqual(output.findings[0], {
        checkId: "alpha",
        title: rule.title,
        status: "verified",
        severity: "Low",
        facts: [{ field: "Widget A", value, location: "Page 1" }],
        versionId: "v1",
        chunkId: "abc",
        location: "Page 1",
        explanation: "Widget A is greater than 0.02. “violet widgets”",
      });
  }
  assert.equal(ai.stats.tokens, 0);
});
test("missing, conflicting and invented evidence is unchecked; provider failure propagates", async () => {
  process.env.PROCESSING_MODE = "synthetic";
  const ai = models(async () => {});
  const blocks = [{ location: "Page 1", text: "Widget A: 3" }];
  for (const hits of [[], [hit, { ...hit, text: "other" }]]) {
    assert.equal(
      (await review(blocks, [rule], 0.9, async () => hits, ai.explain)).checked,
      0,
    );
  }
  const valid = (await ai.explain(rule, hit))!;
  for (const bad of [
    { quote: "invented" },
    { chunkId: "other" },
    { checkId: "other" },
    { versionId: "old" },
    { location: "unknown" },
    { relation: "lt" as const },
    { supported: false },
  ]) {
    assert.equal(
      (
        await review(
          blocks,
          [rule],
          0.9,
          async () => [hit],
          async () => ({ ...valid, ...bad }),
        )
      ).findings.length,
      0,
    );
  }
  await assert.rejects(
    review(
      blocks,
      [rule],
      0.9,
      async () => [hit],
      async () => {
        throw Error("offline");
      },
    ),
  );
});
test("identical queries share retrieval only within the same review", async () => {
  const rules = [rule, { ...rule, id: "beta" }];
  let searches = 0;
  for (let i = 1; i <= 2; i++) {
    const result = await review(
      [{ text: "Widget A: 0.01", location: "Page 1" }],
      rules,
      0.9,
      async () => {
        searches++;
        return [hit];
      },
      async () => assert.fail("Clear checks never need explanations"),
    );
    assert.equal(result.checked, 2);
    assert.equal(searches, i);
  }
});
