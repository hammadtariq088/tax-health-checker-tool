import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  MessageCircle,
  ScanText,
} from "lucide-react";
import { requireAdmin } from "../../../../lib/server";
import s from "./dashboard.module.css";

export const metadata = { title: "Dashboard | Tax Support Hub" };

export default async function Dashboard() {
  const { db, org } = await requireAdmin();
  const count = { head: true, count: "exact" } as const;
  const [scans, leads, documents, active, recent] = await Promise.all([
    db.from("organisations").select("scan_count").eq("id", org).single(),
    db.from("whatsapp_leads").select("*", count).eq("organisation_id", org),
    db.from("versions").select("*", count).eq("org_id", org),
    db
      .from("versions")
      .select("*", count)
      .eq("org_id", org)
      .eq("status", "approved"),
    db
      .from("whatsapp_leads")
      .select("whatsapp_number,source,created_at,status")
      .eq("organisation_id", org)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  const cards = [
    {
      label: "Total scans",
      Icon: ScanText,
      result: { count: scans.data?.scan_count },
    },
    { label: "Total WhatsApp leads", Icon: MessageCircle, result: leads },
    {
      label: "Total knowledge base documents",
      Icon: BookOpen,
      result: documents,
    },
    {
      label: "Active knowledge base documents",
      Icon: FileCheck2,
      result: active,
    },
  ];
  return (
    <div className="stack">
      <h1>Dashboard</h1>
      <div className={s.cards}>
        {cards.map(({ label, Icon, result }) => (
          <div className={s.card} key={label}>
            <span>
              <Icon size={21} aria-hidden />
            </span>
            <strong>{result.count?.toLocaleString("en-PK") ?? "—"}</strong>
            <p>{label}</p>
          </div>
        ))}
      </div>
      {cards.some((c) => c.result.count == null) && (
        <p role="alert">Some totals are unavailable. Refresh to try again.</p>
      )}
      <section className={s.recent}>
        <header>
          <h2>Recent leads</h2>
          <Link href="/admin/leads">
            View all leads <ArrowRight size={16} />
          </Link>
        </header>
        {recent.error ? (
          <p role="alert">Couldn’t load recent leads. Refresh to try again.</p>
        ) : recent.data.length === 0 ? (
          <p>No leads yet.</p>
        ) : (
          <ul>
            {recent.data.map(
              ({ whatsapp_number, source, created_at, status }, index) => (
                <li key={index}>
                  <strong>{whatsapp_number}</strong>
                  <span>{source}</span>
                  <time dateTime={created_at}>
                    {new Date(created_at).toLocaleString("en-GB", {
                      timeZone: "Asia/Karachi",
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}{" "}
                    PKT
                  </time>
                  <b>{status}</b>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
