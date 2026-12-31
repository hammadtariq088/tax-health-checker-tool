import { createHash } from "node:crypto";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import Decimal from "decimal.js";
import type { Block, Chunk, Comparison, Fact, Hit, Rule } from "./contracts";

export class ExtractionError extends Error {}
const errors = {
  damaged:
    "Invalid or unreadable document. Export a new searchable PDF or DOCX.",
  tooLarge:
    "Split the document into smaller files (100 pages and 250,000 characters maximum).",
  encrypted: "Remove password protection and export an unencrypted file.",
  scan: "Text unavailable. Run OCR locally or remove blank pages before uploading.",
  timeout: "Extraction timed out. Simplify the document before retrying.",
};

export async function extract(
  bytes: Uint8Array,
  ext: "pdf" | "docx",
): Promise<Block[]> {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024)
    throw new ExtractionError("Choose a non-empty file up to 10 MB.");
  const magic = Buffer.from(bytes.subarray(0, 8)).toString("latin1");
  if (magic === "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")
    throw new ExtractionError(errors.encrypted);
  if (!(
    (ext === "pdf" && magic.startsWith("%PDF-")) ||
    (ext === "docx" && magic.startsWith("PK\x03\x04"))
  ))
    throw new ExtractionError(errors.damaged);

  const worker = new Worker(join(process.cwd(), "lib/pipeline/extract.mjs"), {
    workerData: { bytes, ext },
    execArgv: [],
    env: {},
    stdout: true,
    stderr: true,
    resourceLimits: {
      maxOldGenerationSizeMb: 192,
      maxYoungGenerationSizeMb: 32,
    },
  });
  worker.stdout.resume();
  worker.stderr.resume();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<Block[]>((resolve, reject) => {
      const fail = (problem: keyof typeof errors = "damaged") =>
        reject(new ExtractionError(errors[problem]));
      timer = setTimeout(() => fail("timeout"), 15000);
      worker.once("error", () => fail());
      worker.once("exit", () => fail());
      worker.once("message", ({ blocks, problem }) =>
        blocks?.length ? resolve(blocks) : fail(problem),
      );
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

export function validateYear(
  blocks: Block[],
  year: number,
  required: boolean,
): void {
  let found = false;
  for (const { text } of blocks) {
    for (const line of text.split(/[\r\n]/)) {
      for (const marker of line.matchAll(/\btax[ \t]+years?\b/gi)) {
        const rest = line.slice(marker.index + marker[0].length).trimStart();
        // General guidance can refer to a tax year without declaring a year.
        if (!required && !/^(?:[:=\d]|is\s+\d)/i.test(rest)) continue;
        const value = rest.match(
          /^(?:[:=]|is\b)?[ \t]*(\d{4})\b(?![ \t]*(?:[-/–]|,|and\b|or\b|to\b)[ \t]*\d)/i,
        );
        if (!value || Number(value[1]) !== year)
          throw new ExtractionError(
            "Check the selected year. Use one unambiguous Tax Year: YYYY.",
          );
        found = true;
      }
    }
  }
  if (required && !found)
    throw new ExtractionError("The return must state Tax Year: YYYY.");
}

// A page, paragraph or table row is a hard citation boundary. Windows overlap only inside a section.
export function chunk(blocks: Block[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const block of blocks) {
    const sections = block.text
      .normalize("NFC")
      .split(/\n(?=[ \t]*(?:section\s+\d|#{1,4} |\d+(?:\.\d+)*\.\s))/i);
    for (const section of sections) {
      const text = section.trim().replace(/[ \t]+/g, " ");
      let start = 0;
      while (start < text.length) {
        let end = Math.min(start + 1200, text.length);
        if (end < text.length) {
          const space = text.lastIndexOf(" ", end);
          if (space > start + 850) end = space;
          if (/[\uDC00-\uDFFF]/.test(text[end])) end--;
        }
        const piece = text.slice(start, end).trim();
        if (piece)
          chunks.push({
            location: block.location,
            text: piece,
            fingerprint: createHash("sha256").update(piece).digest("hex"),
          });
        if (end === text.length) break;
        start = end - 100;
        if (/[\uDC00-\uDFFF]/.test(text[start])) start--;
      }
    }
  }
  return chunks;
}

const identifier =
  /\b(?:cnic|ntn|nic|national (?:tax|identity)|e-?mail|contact|mobile|phone|telephone|address|name|bank|iban|account|routing|swift|passport|taxpayer id)\b/i;
export function redact(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) =>
      identifier.test(line)
        ? "[redacted]"
        : line
            .replace(/\S+@\S+/g, "[redacted]")
            .replace(/\bPK\d\d(?:[ -]?[a-z0-9]){20}\b/gi, "[redacted]")
            .replace(/\+?\d(?:[ ().\/-]*\d){6,}/g, "[redacted]"),
    )
    .join("\n");
}

const normalise = (value: string) =>
  value.trim().replace(/\s+/g, " ").toLowerCase();
const decimal = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
function fieldValue(blocks: Block[], field: string): Fact | null {
  if (!field.trim() || identifier.test(field) || redact(field) !== field)
    return null;
  let result: Fact | null = null;
  for (const block of blocks) {
    for (const line of block.text.split(/[\r\n]/)) {
      const parts = line
        .trim()
        .split(/[:=]\t?|\t/, 3)
        .map((part) => part.trim());
      if (normalise(parts[0]) !== normalise(field)) continue;
      if (
        result ||
        parts.length !== 2 ||
        parts[1].length > 60 ||
        !decimal.test(parts[1])
      )
        return null;
      result = {
        field,
        value: parts[1].replaceAll(",", ""),
        location: block.location,
      };
    }
  }
  return result;
}

export function compare(blocks: Block[], rule: Rule): Comparison {
  const skip = { status: "unchecked" } as const;
  if (
    !rule.approved ||
    (rule.other_field === null) === (rule.threshold === null)
  )
    return skip;
  if (rule.other_field && normalise(rule.field) === normalise(rule.other_field))
    return skip;
  const left = fieldValue(blocks, rule.field);
  const other = rule.other_field ? fieldValue(blocks, rule.other_field) : null;
  const right = other?.value ?? rule.threshold;
  if (!left || !right || !decimal.test(right) || right.length > 60) return skip;
  const order = new Decimal(left.value).comparedTo(right.replaceAll(",", ""));
  const flagged = {
    lt: order < 0,
    gt: order > 0,
    eq: order === 0,
    neq: order !== 0,
  }[rule.operator];
  if (typeof flagged !== "boolean") return skip;
  return {
    status: flagged ? "flagged" : "clear",
    facts: other ? [left, other] : [left],
  };
}

// A second distinct qualifying passage might conflict. A reviewer must resolve it.
export function evidence(
  hits: Hit[],
  rule: Rule,
  minScore: number,
): Hit | null {
  if (
    !rule.approved ||
    !Number.isFinite(minScore) ||
    minScore < 0 ||
    minScore > 1
  )
    return null;
  const qualified = hits.filter(
    (hit) => Number.isFinite(hit.score) && hit.score >= minScore,
  );
  const pinned = qualified.find((hit) => hit.id === rule.chunk_id);
  if (
    !pinned ||
    !pinned.text.trim() ||
    qualified.some((hit) => hit.text !== pinned.text)
  )
    return null;
  return pinned;
}
