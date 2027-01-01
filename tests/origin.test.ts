import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedOrigin } from "../lib/origin";

const host = "tax-health-checker-tool.vercel.app";
const production = `https://${host}`;

test("production requires the configured HTTPS origin and matching Host", () => {
  const headers = new Headers({ host, origin: production });
  assert.ok(isAllowedOrigin(headers, "production", production));
  assert.ok(isAllowedOrigin(headers, "production", production + "/"));
  for (const config of [
    undefined,
    "",
    "https://*.vercel.app",
    production + "/admin",
  ])
    assert.equal(isAllowedOrigin(headers, "production", config), false);

  headers.set("x-forwarded-host", host);
  headers.set("host", "different.vercel.app");
  assert.equal(isAllowedOrigin(headers, "production", production), false);
  headers.delete("host");
  assert.equal(isAllowedOrigin(headers, "production", production), false);
});

test("a matching Host cannot authorize a different scheme, domain or port", () => {
  for (const origin of [
    `http://${host}`,
    production + ":8443",
    production + ".example.org",
    "https://tax-health-checker-tool-preview.vercel.app",
    "https://unrelated.vercel.app",
    "http://localhost:3000",
    "https://127.0.0.1:3000",
  ]) {
    const headers = new Headers({ origin, host: new URL(origin).host });
    assert.equal(
      isAllowedOrigin(headers, "production", production),
      false,
      origin,
    );
  }
});

test("missing, opaque, multiple and malformed origins are rejected without throwing", () => {
  const headers = new Headers({ host });
  assert.equal(isAllowedOrigin(headers, "production", production), false);
  for (const origin of [
    "null",
    "invalid",
    "https://",
    production + "/",
    production + "/admin",
    production + "?q=1",
    production + "#fragment",
    `https://user@${host}`,
    `${production}, https://example.org`,
  ]) {
    headers.set("origin", origin);
    assert.equal(
      isAllowedOrigin(headers, "production", production),
      false,
      origin,
    );
  }
});

test("development permits only loopback on the same host and port", () => {
  for (const host of ["localhost:3000", "127.0.0.1:3199"]) {
    const headers = new Headers({ host, origin: `http://${host}` });
    assert.ok(isAllowedOrigin(headers, "development", undefined));
    assert.ok(isAllowedOrigin(headers, "development", production));
    headers.set("host", "localhost:4000");
    assert.equal(isAllowedOrigin(headers, "development", undefined), false);
  }
  const headers = new Headers({
    host: "localhost.example.org",
    origin: "http://localhost.example.org",
  });
  assert.equal(isAllowedOrigin(headers, "development", undefined), false);
});
