import type { Block, Rule, Hit, Finding } from "./contracts";
import type { Answer } from "./models";
import { compare, evidence, redact } from "./pipeline";

const phrases = {
  gt: "is greater than",
  lt: "is less than",
  eq: "equals",
  neq: "differs from",
};
export function supported(rule: Rule, hit: Hit, reply: Answer | null) {
  return !!(
    reply?.supported &&
    reply.checkId === rule.id &&
    reply.chunkId === rule.chunk_id &&
    reply.chunkId === hit.id &&
    reply.versionId === hit.version_id &&
    reply.location === hit.location &&
    reply.relation === rule.operator &&
    reply.quote.trim().length &&
    reply.quote.length <= 300 &&
    hit.text.includes(reply.quote) &&
    redact(hit.text).includes(reply.quote)
  );
}

export async function review(
  blocks: Block[],
  rules: Rule[],
  minScore: number,
  search: (rule: Rule) => Promise<Hit[]>,
  explain: (rule: Rule, hit: Hit) => Promise<Answer | null>,
) {
  const findings: Finding[] = [];
  // This invocation is scoped to one owner, organisation, year and model.
  const passages = new Map<string, Hit[]>();
  let checked = 0;
  for (const rule of rules) {
    if (!rule.approved) continue;
    const result = compare(blocks, rule);
    if (result.status === "unchecked") continue;
    const query = rule.query.trim();
    const hits = passages.get(query) ?? (await search(rule));
    passages.set(query, hits);
    const source = evidence(hits, rule, minScore);
    if (!source) continue;
    if (result.status === "clear") {
      checked++;
      continue;
    }
    const reply = await explain(rule, source);
    if (!reply || !supported(rule, source, reply)) continue;
    const explanation =
      rule.field +
      " " +
      phrases[rule.operator] +
      " " +
      (rule.other_field ?? rule.threshold) +
      ". “" +
      reply.quote +
      "”";
    findings.push({
      checkId: rule.id,
      title: rule.title,
      status: "verified",
      severity: rule.severity,
      explanation,
      facts: result.facts,
      versionId: source.version_id,
      chunkId: source.id,
      location: source.location,
    });
    checked++;
  }
  return {
    checked,
    total: rules.length,
    status: checked === rules.length ? "complete" : "partial",
    findings,
  };
}
