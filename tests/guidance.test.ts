import { test } from "node:test";
import assert from "node:assert/strict";
import { comparisons, documentYear, guidanceSections } from "../lib/guidance";
test("only explicit source comparisons with a supplied severity are eligible", () => {
  const [result] = comparisons(
    "Flag if Widget A exceeds PKR 1,234.56. Severity: Moderate",
  );
  assert.equal(result.threshold, "1234.56");
  assert.equal(result.field, "Widget A");
  assert.equal(result.severity, "Moderate");
  assert.equal(result.operator, "gt");
  assert.equal(
    comparisons("Widget B differs from [Widget A]; Low risk")[0].other_field,
    "Widget A",
  );
  for (const s of [
    "Widget A exceeds 0",
    "Widget A exceeds 1; high",
    "Widget A exceeds 10% - Low",
    "Do not flag Widget A > 1. Low",
    "Widget > 1; Low unless exempt",
  ])
    assert.equal(comparisons(s).length, 0);
});
test("year from document only", () => {
  const input = (text: string) => [{ location: "Page 1", text }];
  assert.equal(documentYear(input("Tax Year: 2099")), 2099);
  assert.throws(() => documentYear(input("Draft")));
  assert.throws(() => documentYear(input("Tax Year 2098\nTax Year 2099")));
});

test("a short source declaration stays retrievable on a longer page", () => {
  const blocks = guidanceSections([
    {
      location: "Page 2",
      text: "Tax Year: 2099\nWidget > 1. Severity: Low\nNotes",
    },
  ]);
  assert.equal(blocks[1].location, "Page 2");
  assert.equal(blocks[1].text, "Widget > 1. Severity: Low");
});
