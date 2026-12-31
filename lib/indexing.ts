import "server-only";
import { createHash } from "node:crypto";
import { extract, chunk, redact } from "./pipeline";
import { Actor, Problem, reserve, safeMessage, processing } from "./server";
import { embeddingModel, models } from "./models";
import { comparisons, documentYear, guidanceSections } from "./guidance";
import type { Doc } from "./contracts";

export async function indexDocument(
  a: Actor,
  doc: Omit<Doc, "year"> & { year: number | null; updated_at: string },
  uploaded?: Uint8Array,
) {
  processing();
  const { db, org, user } = a;
  if (
    !["failed", "draft"].includes(doc.status) &&
    !(
      doc.status === "processing" &&
      Date.parse(doc.updated_at) < Date.now() - 900000
    )
  )
    throw new Problem("Already indexed or still processing.", 409);
  await reserve(a, 0, 1);
  const change = () =>
    db
      .from("versions")
      .update({
        actor_id: user,
        status: "processing",
        error: null,
        model: embeddingModel(),
      })
      .eq("org_id", org)
      .eq("id", doc.id)
      .eq("updated_at", doc.updated_at);
  const { data: job } = await change().select("updated_at").single();
  if (!job) throw new Problem("Refresh and retry.", 409);
  const finish = (values: object) =>
    db
      .from("versions")
      .update({ ...values, actor_id: user })
      .eq("org_id", org)
      .eq("id", doc.id)
      .eq("updated_at", job.updated_at);
  const ai = models((units) => reserve(a, units));
  try {
    if (!uploaded) {
      const { data: file } = await db.storage
        .from("guidance")
        .download(doc.path);
      if (!file)
        throw new Problem("Unable to read document. Replace the file.");
      uploaded = new Uint8Array(await file.arrayBuffer());
    }
    const blocks = await extract(
      uploaded,
      doc.path.endsWith(".pdf") ? "pdf" : "docx",
    );
    const year = documentYear(blocks);
    if (doc.year !== null && year !== doc.year)
      throw new Problem(
        "Insufficient evidence. The year conflicts with this version.",
      );
    await db
      .from("settings")
      .upsert(
        { year, org_id: org, min_score: 0.8, enabled: true },
        { onConflict: "org_id,year", ignoreDuplicates: true },
      )
      .throwOnError();
    const pieces = chunk(guidanceSections(blocks));
    if (!pieces.length || pieces.length > 500)
      throw new Problem(
        "Split the document into smaller sections (maximum 500 chunks).",
      );
    if (
      pieces.some(
        (p) => redact(p.text) !== p.text || redact(p.location) !== p.location,
      )
    )
      throw new Problem(
        "Possible personal details. Review and remove sensitive lines before indexing.",
      );
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(pieces.map((p) => p.fingerprint)))
      .digest("hex");
    const { data: dupes } = await db
      .from("versions")
      .select("id")
      .eq("org_id", org)
      .eq("year", year)
      .eq("model", embeddingModel())
      .eq("fingerprint", fingerprint)
      .in("status", ["ready", "approved"])
      .throwOnError();
    if (dupes.length)
      throw new Problem(
        "Unchanged document already indexed. Remove this duplicate.",
      );
    const cache = new Map<string, string>();
    const keys = [...new Set(pieces.map((p) => p.fingerprint))];
    for (let i = 0; i < keys.length; i += 30) {
      const { data } = await db
        .from("chunks")
        .select("fingerprint,embedding,versions!inner(org_id,model)")
        .eq("versions.org_id", org)
        .eq("versions.model", embeddingModel())
        .in("fingerprint", keys.slice(i, i + 30))
        .throwOnError();
      for (const row of data) cache.set(row.fingerprint, row.embedding);
    }
    await db.from("chunks").delete().eq("version_id", doc.id).throwOnError();
    const extracted = [];
    for (let i = 0; i < pieces.length; i += 20) {
      const batch = [];
      for (const piece of pieces.slice(i, i + 20)) {
        if (!cache.has(piece.fingerprint))
          cache.set(
            piece.fingerprint,
            JSON.stringify(await ai.embed(piece.text)),
          );
        batch.push({
          ...piece,
          version_id: doc.id,
          embedding: cache.get(piece.fingerprint),
        });
      }
      const { data: rows } = await db
        .from("chunks")
        .insert(batch)
        .select("id,text")
        .throwOnError();
      const checks = rows.flatMap((row) =>
        comparisons(row.text).map((c) => ({
          ...c,
          org_id: org,
          year,
          chunk_id: row.id,
          actor_id: user,
          automatic: true,
        })),
      );
      extracted.push(...checks);
    }
    const { data: ok } = await db
      .rpc("finish_guidance_index", {
        p_actor: user,
        p_org: org,
        p_id: doc.id,
        p_started: job.updated_at,
        p_year: year,
        p_fingerprint: fingerprint,
        p_checks: extracted,
      })
      .throwOnError();
    if (!ok) throw new Problem("Document changed during indexing.", 409);
  } catch (e) {
    await finish({ status: "failed", error: safeMessage(e) });
    throw e;
  } finally {
    console.info("index metrics", JSON.stringify(ai.stats));
  }
}
