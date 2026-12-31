import { z } from "zod";
import { actor, Problem, safeMessage } from "../../../../lib/server";
import { extract } from "../../../../lib/pipeline";

export async function GET(request: Request) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Referrer-Policy": "no-referrer",
  });
  try {
    const { org, reader } = await actor(true);
    const params = new URL(request.url).searchParams;
    const id = z.uuid().parse(params.get("id"));
    const { data: doc } = await reader
      .from("versions")
      .select("title,path")
      .eq("org_id", org)
      .eq("id", id)
      .neq("status", "archived")
      .single();
    if (!doc) throw new Problem("Document unavailable.", 404);
    const { data } = await reader.storage.from("guidance").download(doc.path);
    if (!data) throw new Problem("Document unavailable.", 404);
    const pdf = doc.path.endsWith(".pdf");
    const download = params.get("download") === "1";
    if (!pdf && !download) {
      const blocks = await extract(
        new Uint8Array(await data.arrayBuffer()),
        "docx",
      );
      headers.set("Content-Type", "text/plain; charset=utf-8");
      return new Response(
        blocks.map((b) => b.location + "\n" + b.text).join("\n\n"),
        { headers },
      );
    }
    headers.set(
      "Content-Type",
      pdf
        ? "application/pdf"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    headers.set(
      "Content-Disposition",
      (download ? "attachment" : "inline") +
        "; filename*=UTF-8''" +
        encodeURIComponent(doc.title).replace(/'/g, "%27"),
    );
    return new Response(data, { headers });
  } catch (e) {
    return new Response(safeMessage(e), {
      status: e instanceof Problem ? e.status : 400,
      headers,
    });
  }
}
