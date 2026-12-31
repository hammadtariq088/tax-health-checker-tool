import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32 } from "node:zlib";
import type { Block, Hit, Rule } from "../lib/contracts";
import {
  chunk,
  compare,
  evidence,
  extract,
  ExtractionError,
  redact,
  validateYear,
} from "../lib/pipeline";

import { pdf } from "./pdf";
// Construct stored ZIP entries in memory to exercise real OOXML extraction offline.
function word(body: string, pages = 1) {
  const files = {
    "[Content_Types].xml":
      '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    "word/document.xml":
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body +
      "</w:body></w:document>",
    "docProps/app.xml": "<Properties><Pages>" + pages + "</Pages></Properties>",
  };
  let data = Buffer.alloc(0),
    index = Buffer.alloc(0);
  for (const [name, text] of Object.entries(files)) {
    const bytes = Buffer.from(text);
    const entry = Buffer.alloc(30);
    entry.writeUInt32LE(0x04034b50);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt32LE(crc32(bytes), 14);
    entry.writeUInt32LE(bytes.length, 18);
    entry.writeUInt32LE(bytes.length, 22);
    entry.writeUInt16LE(name.length, 26);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    entry.copy(directory, 6, 4);
    directory.writeUInt32LE(data.length, 42);
    data = Buffer.concat([data, entry, Buffer.from(name), bytes]);
    index = Buffer.concat([index, directory, Buffer.from(name)]);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(3, 8);
  end.writeUInt16LE(3, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(data.length, 16);
  return Buffer.concat([data, index, end]);
}
const rule: Rule = {
  id: "test",
  title: "A compared to B",
  field: "A",
  operator: "gt",
  other_field: "B",
  threshold: null,
  severity: "Low",
  approved: true,
  chunk_id: "c",
  org_id: "synthetic",
  year: 2099,
  query: "compare A and B",
};
const blocks = (text: string): Block[] => [{ text, location: "Page 1" }];

test("PDF preserves page and exact values beyond IEEE precision", async () => {
  const rows = await extract(
    pdf([
      "Tax Year: 2099",
      "A: 9,007,199,254,740,993.01",
      "B: 9007199254740993.00",
    ]),
    "pdf",
  );
  validateYear(rows, 2099, true);
  assert.deepEqual(compare(rows, rule), {
    status: "flagged",
    facts: [
      { field: "A", value: "9007199254740993.01", location: "Page 1" },
      { field: "B", value: "9007199254740993.00", location: "Page 1" },
    ],
  });
});
test("DOCX retains heading, paragraph, split runs and table rows", async () => {
  const input = word(
    '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Tax Year: 2099</w:t></w:r></w:p><w:p><w:r><w:t>A: </w:t></w:r><w:r><w:t>0</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
  );
  const rows = await extract(input, "docx");
  assert.equal(rows[1].location, "Heading 1 · Paragraph 2");
  assert.deepEqual(rows[2], { text: "B\t1", location: "Table 1 · Row 1" });
  assert.equal(compare(rows, rule).status, "clear");
});
test("reject invalid, encrypted, oversized and unsearchable files", async () => {
  await assert.rejects(extract(word(""), "pdf"), ExtractionError);
  await assert.rejects(
    extract(Buffer.from("%PDF-1.5"), "pdf"),
    ExtractionError,
  );
  await assert.rejects(
    extract(Buffer.from("d0cf11e0a1b11ae1", "hex"), "docx"),
    /unencrypted/,
  );
  await assert.rejects(extract(pdf([]), "pdf"), /OCR/);
  await assert.rejects(extract(word("<w:p/>", 101), "docx"), /100 pages/);
  await assert.rejects(extract(word("<w:p>"), "docx"), /Invalid/);
  await assert.rejects(extract(Buffer.alloc(10485761), "pdf"), /10 MB/);
});
test("missing, duplicate, malformed, unsupported and unapproved stay unchecked", () => {
  for (const value of [
    "",
    "A:",
    "A: -",
    "A: 1\nA: 2",
    "A: 1\nA: 1",
    "A: 2 or 3",
    "A: 1,20",
    "A: NaN",
    "A: 1e6",
    "A: 1.0.2",
  ]) {
    assert.equal(
      compare(blocks(value + "\nB: 0"), rule).status,
      "unchecked",
      value,
    );
  }
  assert.equal(
    compare(blocks("A: 1\nB: 0"), { ...rule, approved: false }).status,
    "unchecked",
  );
  assert.equal(
    compare(blocks("A: 0"), {
      ...rule,
      threshold: "0",
      other_field: null,
      operator: "eq",
    }).status,
    "flagged",
  );
  assert.equal(
    compare(blocks("CNIC: 12\nB: 0"), { ...rule, field: "CNIC" }).status,
    "unchecked",
  );
});
test("year must be supported, unambiguous and consistent", () => {
  for (const text of [
    "",
    "Tax Year: 2098",
    "Tax Year: 2099/00",
    "Tax Year 2099\nTax Year: 2100",
  ]) {
    assert.throws(
      () => validateYear(blocks(text), 2099, true),
      ExtractionError,
    );
  }
  validateYear(blocks("Example"), 2099, false);
});
test("passages overlap only within a section and fingerprints are location independent", () => {
  const chunks = chunk(blocks("a".repeat(1300) + "\nSection 2\nB"));
  assert.deepEqual(
    chunks.map((c) => c.text.length),
    [1200, 200, 11],
  );
  assert.equal(
    chunks[2].fingerprint,
    chunk([{ text: "Section 2\nB", location: "Page 3" }])[0].fingerprint,
  );
});
test("pinned citation must pass score with no competing evidence", () => {
  const hit: Hit = {
    ...chunk(blocks("sample"))[0],
    score: 0.91,
    id: "c",
    version_id: "v",
  };
  assert.equal(evidence([hit], rule, 0.9), hit);
  assert.equal(evidence([], rule, 0.9), null);
  assert.equal(evidence([hit], rule, 0.95), null);
  assert.equal(evidence([hit], { ...rule, chunk_id: "wrong" }, 0.9), null);
  assert.equal(
    evidence([hit, { ...hit, id: "other", text: "different" }], rule, 0.9),
    null,
  );
});
test("contact, bank and identifier strings suppressed", () => {
  const input =
    "CNIC: synthetic\nNTN 1234\nBank account: test\na@example.com\n+92 300 1234567\nPK00TEST1234567890123456";
  assert.equal(redact(input), Array(6).fill("[redacted]").join("\n"));
});
