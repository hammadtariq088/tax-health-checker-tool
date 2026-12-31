export type Scope = { org_id: string; year: number }; // Pakistan, individual only
export type Block = { location: string; text: string };
export type Chunk = Block & { fingerprint: string };
export type Hit = Chunk & { id: string; version_id: string; score: number };
export type Rule = Scope & {
  id: string;
  title: string;
  field: string;
  operator: "gt" | "lt" | "neq" | "eq";
  other_field: string | null;
  threshold: string | null;
  severity: "Significant" | "Moderate" | "Low";
  query: string;
  chunk_id: string;
  approved: boolean;
};
export type Fact = { field: string; value: string; location: string };
export type Comparison =
  { status: "unchecked" } | { status: "clear" | "flagged"; facts: Fact[] };
export type Finding = {
  checkId: string;
  status: "verified";
  title: string;
  severity: Rule["severity"];
  explanation: string;
  facts: Fact[];
  versionId: string;
  chunkId: string;
  location: string;
};
export type Settings = Scope & { min_score: number; enabled: boolean };
export type Doc = Scope & {
  id: string;
  title: string;
  path: string;
  status: "draft" | "processing" | "ready" | "approved" | "failed" | "archived";
  error: string | null;
  fingerprint: string | null;
  model: string | null;
};
