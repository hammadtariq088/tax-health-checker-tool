"use server";
import { requireAdmin } from "../../../../lib/server";
import type { Doc } from "../../../../lib/contracts";

export type Entry = Pick<Doc, "id" | "title" | "status" | "error"> & {
  type: "PDF" | "DOCX";
  size: number | null;
  created: string;
};
export type DocumentList = {
  rows: Entry[];
  total: number;
  page: number;
  pages: number;
  unavailable: boolean;
};

// Use POST for searches so filenames never become part of the page URL.
export async function documents(
  search: string,
  page: number,
): Promise<DocumentList> {
  const { reader, org } = await requireAdmin();
  const size = 10;
  if (
    typeof search !== "string" ||
    search.length > 200 ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 1000000
  )
    throw new Error("Invalid document search");
  const offset = (page - 1) * size;
  let query = reader
    .from("versions")
    .select("id,title,path,byte_size,created_at,status,error", {
      count: "exact",
    })
    .eq("org_id", org);
  if (search)
    query = query.ilike(
      "title",
      "%" + search.replace(/[\\%_]/g, "\\$&").replaceAll("*", "\\%") + "%",
    );
  const { data, error, count } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + size - 1);
  if (page > 1 && (error?.code === "PGRST103" || (data && !data.length)))
    return documents(search, 1);
  return {
    rows: (data ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      type: row.path.endsWith(".pdf") ? "PDF" : "DOCX",
      size: row.byte_size,
      created: row.created_at,
      status: row.status,
      error: row.error,
    })),
    total: count ?? 0,
    page,
    pages: Math.max(1, Math.ceil((count ?? 0) / size)),
    unavailable: !!error,
  };
}
