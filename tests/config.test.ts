import { test } from "node:test";
import assert from "node:assert/strict";
import { supabaseConfig, processingMode } from "../lib/config";

test("only project HTTPS origins and loopback are accepted", () => {
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test";
  process.env.SUPABASE_SECRET_KEY = "server-test";
  for (const url of [
    "http://127.0.0.1:54321",
    "http://localhost:54321",
    "https://example.supabase.co",
  ]) {
    process.env.SUPABASE_URL = url + "/";
    assert.equal(supabaseConfig()?.url, url);
  }
  for (const url of [
    "",
    "http://example.supabase.co",
    "https://example.supabase.co.attacker.test",
    "https://example.supabase.co/rest/v1",
    "https://supabase.com/dashboard",
    "https://x@example.supabase.co",
  ]) {
    process.env.SUPABASE_URL = url;
    assert.equal(supabaseConfig(), null);
  }
  process.env.SUPABASE_URL = "https://example.supabase.co";
  delete process.env.SUPABASE_SECRET_KEY;
  assert.equal(supabaseConfig(), null);
  delete process.env.PROCESSING_MODE;
  assert.equal(processingMode(), "disabled");
});
