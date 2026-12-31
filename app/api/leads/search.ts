import "server-only";
import { z } from "zod";
import type { Actor } from "../../../lib/server";
import { stages, pageSize, type LeadPage } from "./types";

const params = z.object({
  phone: z
    .string()
    .trim()
    .max(32)
    .regex(/^[+\d ()-]*$/)
    .transform((s) => s.replace(/\D/g, "")),
  date: z.union([z.literal(""), z.iso.date()]),
  status: z.union([z.literal(""), z.enum(stages)]),
  page: z.number().int().min(1).max(1_000_000),
  export: z.boolean().optional(),
});
export async function searchLeads(
  { reader, org }: Actor,
  body: unknown,
): Promise<LeadPage> {
  const filters = params.parse(body);
  const size = filters.export ? 500 : pageSize;
  const start = (filters.page - 1) * size;
  let q = reader
    .from("whatsapp_leads")
    .select("id,whatsapp_number,source,status,created_at", { count: "exact" })
    .eq("organisation_id", org);
  if (filters.phone) q = q.like("whatsapp_number", "%" + filters.phone + "%");
  if (filters.status) q = q.eq("status", filters.status);
  if (filters.date) {
    const midnight = Date.parse(filters.date + "T00:00:00+05:00");
    q = q
      .gte("created_at", new Date(midnight).toISOString())
      .lt("created_at", new Date(midnight + 86400000).toISOString());
  }
  const { data, count } = await q
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + size - 1)
    .throwOnError();
  return { rows: data, total: count ?? data.length };
}
