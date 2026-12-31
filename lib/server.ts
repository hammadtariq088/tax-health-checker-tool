import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseConfig, processingMode } from "./config";
import { ExtractionError } from "./pipeline";

export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export async function session(writable = false) {
  const config = supabaseConfig();
  if (!config) throw new Problem("Supabase is not configured.", 503);
  const jar = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll(values) {
        if (!writable) return; // Proxy persists refreshes outside session mutations.
        for (const { name, value, options } of values)
          jar.set(name, value, { ...options, httpOnly: true });
      },
    },
  });
}
export async function actor(admin = false) {
  const client = await session();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) throw new Problem("Please sign in.", 401);
  const { data } = await client
    .from("memberships")
    .select("org_id,role")
    .eq("user_id", user.id)
    .single();
  if (!data || (admin && data.role !== "admin"))
    throw new Problem("Access denied.", 403);
  return {
    db: serviceDb(),
    reader: client,
    user: user.id,
    org: data.org_id as string,
    admin: data.role === "admin",
  };
}
export function serviceDb() {
  const config = supabaseConfig();
  if (!config) throw new Problem("Supabase is not configured.", 503);
  const db = createClient(config.url, config.secret, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (url, init) => fetch(url, { ...init, cache: "no-store" }),
    },
  });
  return db;
}
export async function publicOrg(db: ReturnType<typeof serviceDb>) {
  const selected = process.env.PUBLIC_ORGANISATION_ID?.trim();
  const query = db.from("organisations").select("id");
  if (selected) query.eq("id", z.uuid().parse(selected));
  const { data } = await query.limit(2);
  if (data?.length !== 1)
    throw new Problem("Public service is not configured.", 503);
  return data[0].id as string;
}
export type Actor = Awaited<ReturnType<typeof actor>>;
export const requireAdmin = cache(async () => {
  try {
    return await actor(true);
  } catch {
    redirect("/admin/login");
  }
});
export function processing() {
  const mode = processingMode();
  if (mode === "disabled") throw new Problem("Processing is disabled.", 403);
  return mode;
}
export function safeMessage(e: unknown) {
  return e instanceof Problem || e instanceof ExtractionError
    ? e.message
    : e instanceof z.ZodError
      ? "Check all required values."
      : "Operation failed. Please retry or contact the administrator.";
}
export async function endpoint(request: Request, work: () => Promise<unknown>) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (request.method !== "GET") {
      const origin = request.headers.get("origin");
      if (
        !origin ||
        new URL(origin).host !== request.headers.get("host") ||
        !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)
      )
        throw new Problem("Invalid origin.", 403);
      const length = Number(request.headers.get("content-length"));
      const limit = request.headers
        .get("content-type")
        ?.startsWith("multipart/form-data")
        ? 10493952
        : 16384;
      if (!length || length > limit)
        throw new Problem("Invalid request size.", 413);
    }
    return Response.json(await work(), { headers });
  } catch (e) {
    return Response.json(
      { error: safeMessage(e) },
      {
        status:
          e instanceof Problem
            ? e.status
            : e instanceof ExtractionError || e instanceof z.ZodError
              ? 400
              : 500,
        headers,
      },
    );
  }
}
export async function upload(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > 10485760)
    throw new Problem("Choose a non-empty file up to 10 MB.");
  if (!/\.(pdf|docx)$/i.test(file.name))
    throw new Problem("Choose a searchable PDF or DOCX.");
  const ext = z
    .enum(["pdf", "docx"])
    .parse(file.name.toLowerCase().split(".").pop());
  const bytes = new Uint8Array(await file.arrayBuffer());
  const magic = Buffer.from(bytes.subarray(0, 5)).toString("latin1");
  if (magic.startsWith("\xd0\xcf\x11\xe0"))
    throw new Problem(
      "Remove password protection and export a searchable PDF or DOCX.",
    );
  if (
    ext === "pdf" ? !magic.startsWith("%PDF-") : !magic.startsWith("PK\x03\x04")
  )
    throw new Problem("Choose a valid searchable PDF or DOCX.");
  return { bytes, ext };
}
export async function reserve({ db, user }: Actor, units: number, runs = 0) {
  const { data, error } = await db.rpc("reserve_usage", {
    p_user: user,
    p_units: units,
    p_limit: 200000,
    p_runs: runs,
  });
  if (error || !data)
    throw new Problem("Usage limit reached or unavailable. Try later.", 429);
}
