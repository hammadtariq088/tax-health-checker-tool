export const stages = [
  "New",
  "Contacted",
  "Qualified",
  "Converted",
  "Closed",
] as const;
export type Stage = (typeof stages)[number];
export type Lead = {
  id: string;
  whatsapp_number: string;
  source: "Report" | "Sample" | "Synthetic";
  status: Stage;
  created_at: string;
};
export type LeadPage = { rows: Lead[]; total: number };
export type Filter = { phone: string; date: string; status: string };
export const emptyFilter: Filter = { phone: "", date: "", status: "" };
export const pageSize = 15;
