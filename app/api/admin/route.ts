import { z } from "zod";
import { actor, endpoint, Problem, upload } from "../../../lib/server";
import { processingMode } from "../../../lib/config";
import { indexDocument } from "../../../lib/indexing";
import { embeddingModel } from "../../../lib/models";

export async function POST(req: Request) {
  return endpoint(req, async () => {
    const a = await actor(true);
    const { db, user, org } = a;
    const bucket = db.storage.from("guidance");
    const versions = () => db.from("versions").select("*").eq("org_id", org);
    const archive = async (id: string) => {
      await db
        .from("versions")
        .update({ status: "archived", actor_id: user })
        .eq("org_id", org)
        .eq("id", id)
        .select("id")
        .single()
        .throwOnError();
    };
    if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
      const form = await req.formData();
      const { bytes, ext } = await upload(form);
      const file = form.get("file") as File;
      const title = file.name
        .split(/[\\/]/)
        .pop()!
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim();
      if (!title || title.length > 200)
        throw new Problem("Use a filename up to 200 characters.");
      const id = crypto.randomUUID(),
        path = org + "/" + id + "." + ext;
      const old = form.get("replace");
      if (old)
        await versions()
          .eq("id", z.uuid().parse(old))
          .neq("status", "archived")
          .single()
          .throwOnError();
      const stored = await bucket.upload(path, bytes, {
        contentType:
          ext === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        cacheControl: "0",
      });
      if (stored.error)
        throw new Problem(
          "Storage upload failed. Check the file and private bucket.",
        );
      const { data: doc, error } = await db
        .from("versions")
        .insert({
          id,
          title,
          path,
          org_id: org,
          year: null,
          actor_id: user,
          previous_id: old || null,
          byte_size: bytes.length,
        })
        .select("*")
        .single();
      if (error || !doc) {
        await bucket.remove([path]);
        throw new Problem(
          "Unable to save this draft. Check database setup and try again.",
          503,
        );
      }
      if (processingMode() === "disabled") return { ok: true, status: "draft" };
      await indexDocument(a, doc, bytes);
      return { ok: true, status: "ready" };
    }
    const { id, action } = z
      .object({
        id: z.uuid(),
        action: z.enum(["index", "approve", "archive", "delete"]),
      })
      .parse(await req.json());
    const { data: doc } = await versions().eq("id", id).single().throwOnError();
    switch (action) {
      case "index":
        await indexDocument(a, doc);
        return { ok: true, status: "ready" };
      case "approve":
        await db
          .from("versions")
          .update({ status: "approved", actor_id: user })
          .eq("org_id", org)
          .eq("id", id)
          .eq("status", "ready")
          .eq("model", embeddingModel())
          .select("id")
          .single()
          .throwOnError();
        break;
      case "archive":
        await archive(id);
        break;
      case "delete":
        if (doc.status !== "archived") await archive(id);
        if ((await bucket.remove([doc.path])).error)
          throw new Problem(
            "Archived. Retry deletion to remove the stored file.",
          );
        await db
          .from("versions")
          .delete()
          .eq("org_id", org)
          .eq("id", id)
          .throwOnError();
        break;
    }
    return { ok: true };
  });
}
