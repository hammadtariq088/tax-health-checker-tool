import { z } from "zod";
import { actor, endpoint } from "../../../../lib/server";
import { searchLeads } from "../search";
import { stages } from "../types";
export async function POST(req: Request) {
  return endpoint(req, async () => {
    const admin = await actor(true);
    const body = await req.json();
    const action = z.enum(["list", "delete", "update"]).parse(body.action);
    if (action === "list") return searchLeads(admin, body);
    const id = z.uuid().parse(body.id);
    const table = admin.reader.from("whatsapp_leads");
    const mutation =
      action === "delete"
        ? table.delete()
        : table.update({ status: z.enum(stages).parse(body.status) });
    await mutation
      .eq("organisation_id", admin.org)
      .eq("id", id)
      .select("id")
      .single()
      .throwOnError();
    return { ok: true };
  });
}
