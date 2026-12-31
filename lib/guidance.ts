import type { Block, Rule } from "./contracts";
import { ExtractionError, redact, validateYear } from "./pipeline";

export function documentYear(blocks: Block[]) {
  const marker = blocks
    .map(
      (b) =>
        b.text.match(
          /\btax[ \t]+year[ \t]*(?:[:=]|is\b)?[ \t]*(\d{4})\b/i,
        )?.[1],
    )
    .find(Boolean);
  const year = Number(marker);
  if (!Number.isInteger(year) || year < 2000 || year > 2099)
    throw new ExtractionError(
      "Insufficient evidence. The document needs one explicit tax year.",
    );
  validateYear(blocks, year, true);
  return year;
}

// Only fully specified statements are eligible. Never infer an operator, amount
// or severity from the subject, a percentage, a recommendation or model output.
const ops: Record<string, Rule["operator"]> = {
  ">": "gt",
  exceeds: "gt",
  "is greater than": "gt",
  "is above": "gt",
  "<": "lt",
  "is less than": "lt",
  "is below": "lt",
  "=": "eq",
  equals: "eq",
  "is equal to": "eq",
  "!=": "neq",
  "differs from": "neq",
  "is not equal to": "neq",
};
const statement =
  /^(?:flag (?:if |when )?)?(?<field>[\p{L}][\p{L}0-9 ()_/-]{0,119}?)\s+(?<op>exceeds|is greater than|is above|is less than|is below|equals|is equal to|differs from|is not equal to|>|<|=|!=)\s+(?:(?:PKR\s*)?(?<amount>-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)|\[(?<other>[\p{L}][\p{L}0-9 ()_/-]{0,119})\])\s*[.;|,–—:-]\s*(?:severity\s*[:=]?\s*)?(?<severity>significant|moderate|low)(?: risk)?[.]?$/iu;

export function comparisons(text: string) {
  const checks: Pick<
    Rule,
    | "title"
    | "field"
    | "operator"
    | "threshold"
    | "other_field"
    | "severity"
    | "query"
  >[] = [];
  for (const line of text.split(/\r?\n/)) {
    const query = line.trim();
    const match = statement.exec(query)?.groups;
    if (
      !match ||
      redact(query) !== query ||
      /\b(?:except|unless|example|ignore|not|only|if|when|and|or)\b/i.test(
        match.field,
      )
    )
      continue;
    const severity = (["Low", "Moderate", "Significant"] as const).find(
      (s) => s.toLowerCase() === match.severity.toLowerCase(),
    );
    const threshold = match.amount?.replaceAll(",", "") ?? null;
    if (!severity || (threshold && threshold.length > 60)) continue;
    checks.push({
      title: match.field,
      field: match.field,
      operator: ops[match.op.toLowerCase().replace(/\s+/g, " ")],
      threshold,
      other_field: match.other ?? null,
      severity,
      query,
    });
  }
  return checks;
}

// Keep each explicit statement together with its exact original page or block.
// Avoid losing short statements in a long contextual embedding.
export function guidanceSections(blocks: Block[]) {
  return blocks.flatMap((block) => {
    const sections: Block[] = [];
    let context: string[] = [];
    function flush() {
      if (context.length) sections.push({ ...block, text: context.join("\n") });
      context = [];
    }
    for (const line of block.text.split(/\r?\n/)) {
      if (comparisons(line).length) {
        flush();
        sections.push({ ...block, text: line.trim() });
      } else context.push(line);
    }
    flush();
    return sections;
  });
}
