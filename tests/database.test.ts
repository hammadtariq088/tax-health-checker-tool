import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { readFileSync, readdirSync } from "node:fs";

// A real in-memory Postgres engine with stubs for Supabase-owned schemas.
// Assertions in the SQL files raise exceptions on failure. pgTAP and cron
// require the full Supabase stack, so only their wrappers are omitted here.
test("offline SQL isolation, vector search and report publication", async () => {
  const db = new PGlite({ extensions: { vector } });
  try {
    await db.exec(`
 create role authenticated; create role anon; create role service_role bypassrls;
 create schema auth; create schema storage; create schema extensions;
 create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
 create function auth.uid() returns uuid stable language sql as $$ select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid $$;
 create table storage.buckets (id text, name text,public boolean,file_size_limit int,allowed_mime_types text[]);
 create table storage.objects (bucket_id text,name text);
 alter table storage.objects enable row level security;
 grant usage on schema storage,extensions,auth to authenticated,anon,service_role;
 grant select on storage.objects to authenticated;
 `);
    const editor = (name: string) =>
      readFileSync("supabase/sql-editor/" + name + ".sql", "utf8");
    const preflight = await db.query<{ issue: string }>(editor("00_preflight"));
    assert.ok(
      preflight.rows.every((row) => row.issue.startsWith("Missing extension:")),
    );
    await db.exec(
      readFileSync("supabase/migrations/20261230000100_checker.sql", "utf8"),
    );
    const phase7 = readFileSync(
      "supabase/migrations/20261231000100_phase7.sql",
      "utf8",
    );
    await db.exec(phase7.replace(/^select cron.schedule.*$/gm, ""));
    for (const script of ["guidance", "guest", "leads"])
      await db.exec(readFileSync("tests/" + script + ".sql", "utf8"));
    for (const name of readdirSync("supabase/tests/database").filter((s) =>
      s.endsWith(".sql"),
    )) {
      const sql = readFileSync(
        "supabase/tests/database/" + name,
        "utf8",
      ).replace(
        /^create extension if not exists pgtap.*$|^select (plan|pass|\* from finish).*$/gim,
        "",
      );
      await db.exec(sql);
    }
    const uid = "12545678-1234-4234-8234-123456789001";
    await db.exec(`insert into auth.users values ('${uid}',now())`);
    const setup = editor("03_first_admin")
      .replace("<confirmed-auth-user-uuid>", uid)
      .replace("<organisation-name>", "Test lab");
    await db.exec(setup);
    // Stub the cron catalog only. This test does not run the scheduled job.
    await db.exec(
      "create schema cron; create table cron.job(jobname text,active boolean);insert into cron.job values('purge-expired-checker-reports',true)",
    );
    const verification = await db.query(editor("04_verify"));
    assert.ok(
      Object.values(verification.rows[0] as Record<string, boolean>).every(
        Boolean,
      ),
    );
    await assert.rejects(db.exec(setup), /first administrator/);
    await db.exec("rollback");
  } finally {
    await db.close();
  }
});
