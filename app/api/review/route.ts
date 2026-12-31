import { guest, reserveGuest } from "../../../lib/guest";
import { documentYear } from "../../../lib/guidance";
import { z } from "zod";
import { endpoint, processing, Problem, upload } from "../../../lib/server";
import { retentionHours } from "../../../lib/config";
import { extract } from "../../../lib/pipeline";
import { models, embeddingModel } from "../../../lib/models";
import { review } from "../../../lib/review";
import type { Rule, Hit } from "../../../lib/contracts";

const insufficient =
  "Insufficient evidence for a verified review. Please request a manual review.";

export async function POST(req: Request) {
  return endpoint(req, async () => {
    if (req.headers.get("content-type")?.startsWith("application/json")) {
      const { id } = z
        .object({ id: z.uuid(), action: z.literal("delete") })
        .parse(await req.json());
      const actor = await guest(false);
      if (!actor) throw new Problem("Report unavailable.", 404);
      const { data, error } = await actor.db
        .from("runs")
        .delete()
        .eq("guest_id", actor.id)
        .eq("org_id", actor.org)
        .eq("id", id)
        .select("id")
        .maybeSingle();
      if (error || !data) throw new Problem("Report unavailable.", 404);
      return { ok: true };
    }
    const mode = processing();
    const a = await guest(true);
    if (!a) throw new Problem("Guest session unavailable.", 503);
    const { db, id, org } = a;
    await reserveGuest(a, 0, 1);
    const form = await req.formData();
    if (
      form.get("consent") !== "yes" ||
      (mode === "synthetic" && form.get("synthetic") !== "yes")
    )
      throw new Problem("Explicit consent is required.");
    const { bytes, ext } = await upload(form);
    const blocks = await extract(bytes, ext).finally(() => bytes.fill(0));
    const year = documentYear(blocks);
    const { data: setting } = await db
      .from("settings")
      .select("min_score")
      .eq("org_id", org)
      .eq("year", year)
      .eq("enabled", true)
      .maybeSingle()
      .throwOnError();
    if (!setting) throw new Problem("No approved guidance available");
    const model = embeddingModel();
    const { data: sources } = await db
      .from("versions")
      .select("id")
      .eq("org_id", org)
      .eq("year", year)
      .eq("model", model)
      .eq("status", "approved")
      .limit(1)
      .throwOnError();
    if (!sources.length) throw new Problem("No approved guidance available");
    const ai = models((units) => reserveGuest(a, units));
    const { data: run } = await db
      .from("runs")
      .insert({
        guest_id: id,
        synthetic: mode === "synthetic",
        org_id: org,
        year,
        expires_at: new Date(
          Date.now() + retentionHours() * 3600000,
        ).toISOString(),
      })
      .select("id")
      .single()
      .throwOnError();
    try {
      const { data: rules } = await db
        .from("rules")
        .select("*,chunks!inner(versions!inner(model,status))")
        .eq("chunks.versions.model", model)
        .eq("chunks.versions.status", "approved")
        .eq("automatic", true)
        .eq("org_id", org)
        .eq("year", year)
        .eq("approved", true)
        .order("id")
        .limit(51)
        .throwOnError();
      if (!rules.length || rules.length > 50) throw new Problem(insufficient);
      const seen = new Set<string>();
      for (const check of rules) {
        const key = check.field.trim().toLowerCase();
        if (seen.has(key)) throw new Problem(insufficient);
        seen.add(key);
      }
      const result = await review(
        blocks,
        rules as Rule[],
        setting.min_score,
        async (rule) => {
          const vector = await ai.embed(rule.query);
          const { data } = await db
            .rpc("match_guest_chunks", {
              p_guest: id,
              p_org: org,
              p_year: year,
              p_model: model,
              p_embedding: JSON.stringify(vector),
              p_limit: 5,
            })
            .throwOnError();
          return data as Hit[];
        },
        ai.explain,
      );
      if (!result.checked) throw new Problem(insufficient);
      const { data: ok } = await db
        .rpc("publish_guest_run", {
          p_guest: id,
          p_id: run.id,
          p_checked: result.checked,
          p_rules: rules.map((r) => r.id),
          p_model: model,
          p_score: setting.min_score,
          p_findings: result.findings,
        })
        .throwOnError();
      if (!ok)
        throw new Problem("Guidance changed during review. Please retry.", 409);
      return { ok: true };
    } catch (e) {
      if (e instanceof Problem && e.message === insufficient) {
        await db
          .from("runs")
          .delete()
          .eq("id", run.id)
          .eq("guest_id", id)
          .eq("org_id", org)
          .eq("status", "processing")
          .throwOnError();
        throw e;
      }
      await db
        .from("runs")
        .update({ status: "failed" })
        .eq("id", run.id)
        .eq("guest_id", id)
        .eq("org_id", org)
        .eq("status", "processing");
      throw e;
    } finally {
      console.info("review metrics", JSON.stringify(ai.stats));
    }
  });
}
