import { requireAdmin } from "../../../../lib/server";
import { processingMode } from "../../../../lib/config";
import { documents } from "./documents";
import Library from "./Library";

export const metadata = { title: "Knowledge Base | Tax Support Hub" };

export default async function KnowledgeBase() {
  const { reader, org } = await requireAdmin();
  const enabled = processingMode() !== "disabled";
  const drafts = enabled
    ? await reader
        .from("versions")
        .select("id")
        .eq("org_id", org)
        .eq("status", "draft")
        .order("created_at")
        .limit(10)
    : null;
  return (
    <Library
      initial={await documents("", 1)}
      enabled={enabled}
      pending={drafts?.data?.map((doc) => doc.id) ?? []}
    />
  );
}
