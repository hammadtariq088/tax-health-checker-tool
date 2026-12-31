import { requireAdmin } from "../../../../lib/server";
import { searchLeads } from "../../../api/leads/search";
import { emptyFilter } from "../../../api/leads/types";
import Leads from "./Leads";

export default async function LeadsPage() {
  const admin = await requireAdmin();
  const initial = await searchLeads(admin, { ...emptyFilter, page: 1 });
  return <Leads initial={initial} />;
}
