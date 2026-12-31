import Link from "next/link";
import { LockedFinding } from "../../components/LockedFinding";
import {
  CloudUpload,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  ChevronDown,
  MessageCircle,
} from "lucide-react";
import { processingMode } from "../../lib/config";
import { guest } from "../../lib/guest";
import type { Finding } from "../../lib/contracts";
import { Delete } from "./Delete";
import s from "./results.module.css";
export const dynamic = "force-dynamic";
const levels = {
  Significant: [ShieldAlert, s.high],
  Moderate: [TriangleAlert, s.medium],
  Low: [ShieldCheck, s.low],
} as const;
async function reports(synthetic: boolean) {
  const a = await guest(false);
  const { data: runs } = a
    ? await a.db
        .from("runs")
        .select(
          "id,year,status,expires_at,total,checked,finding_count,findings(position,payload)",
        )
        .eq("synthetic", synthetic)
        .eq("org_id", a.org)
        .eq("guest_id", a.id)
        .gt("expires_at", new Date().toISOString())
        .lte("findings.position", 3)
        .order("created_at", { ascending: false })
        .throwOnError()
    : { data: [] };
  return runs;
}
export default async function Results() {
  const synthetic = processingMode() === "synthetic";
  const runs = await reports(synthetic).catch(() => null);
  const phone = process.env.CONFIRMED_WHATSAPP_NUMBER;
  return (
    <div className={s.results}>
      <div className={s.heading}>
        <h1>Your Return Health Check{synthetic ? " · Synthetic" : ""}</h1>
        <Link className="button" href="/">
          <CloudUpload size={17} />
          New scan
        </Link>
      </div>
      {!runs && (
        <section role="alert">
          Reports are temporarily unavailable. Please refresh to retry.
        </section>
      )}
      {runs?.length === 0 && (
        <section>
          <h2>No reports available</h2>
          <p>
            Reports from this browser appear here until they expire or you
            delete them.
          </p>
        </section>
      )}
      {runs?.map((run) => {
        const shown: Finding[] = run.findings
          .filter((item) => item.position >= 1 && item.position <= 3)
          .sort((a, b) => a.position - b.position)
          .slice(0, 3)
          .map((f) => f.payload);
        const locked = run.finding_count - shown.length;
        return (
          <div key={run.id} className="stack">
            <div className={s.row}>
              <strong>
                Tax year {run.year} · Individual · {run.status}
              </strong>
              <Delete id={run.id} expires={run.expires_at} />
            </div>
            {run.status === "failed" || run.status === "processing" ? (
              <p role="status">
                {run.status === "failed"
                  ? "Review failed. Please try again."
                  : "Processing… Refresh to see your report."}
              </p>
            ) : (
              <>
                <div className={s.summary}>
                  <div className={s.total}>
                    <strong>{run.finding_count}</strong>
                    <div>
                      Verified findings
                      <span>
                        {run.checked} of {run.total} checks completed
                      </span>
                    </div>
                  </div>
                  {Object.entries(levels).map(([name, [Icon, tone]]) => (
                    <div className={s.count} key={name}>
                      <span className={s.tile + " " + tone}>
                        <Icon size={25} />
                      </span>
                      <div>
                        <strong>
                          {shown.filter((f) => f.severity === name).length}
                        </strong>
                        {name} shown
                      </div>
                    </div>
                  ))}
                </div>
                <section>
                  <div className={s.row}>
                    <h2>Your scan results</h2>
                    <span>
                      {shown.length} of {run.finding_count} available
                    </span>
                  </div>
                  {run.status === "partial" && (
                    <p className={s.notice}>
                      {run.total - run.checked} unchecked. Missing, ambiguous or
                      unsupported evidence requires manual review.
                    </p>
                  )}
                  {!shown.length ? (
                    <div className={s.clear}>
                      No verified findings for completed checks.
                    </div>
                  ) : (
                    <div className={s.cards}>
                      {shown.map((f) => {
                        const [Icon, tone] = levels[f.severity];
                        return (
                          <article key={f.checkId}>
                            <div className={s.row}>
                              <Icon />
                              <span className={s.badge + " " + tone}>
                                {f.severity}
                              </span>
                            </div>
                            <h3>{f.title}</h3>
                            <p>{f.explanation}</p>
                            <details>
                              <summary>
                                <span>View evidence</span>
                                <span>Hide evidence</span>
                                <ChevronDown size={15} />
                              </summary>
                              <div className={s.evidence}>
                                {f.facts.map((fact) => (
                                  <p key={fact.field}>
                                    {fact.field} · {fact.value} ·{" "}
                                    {fact.location}
                                  </p>
                                ))}
                                <span>
                                  Check {f.checkId} · {f.status}
                                </span>
                                <span>
                                  Version {f.versionId} · {f.location}
                                </span>
                                <span>Chunk {f.chunkId}</span>
                              </div>
                            </details>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </section>
                {locked > 0 && (
                  <section>
                    <div className={s.row}>
                      <h2>Additional findings</h2>
                      <span>
                        <LockKeyhole size={16} /> {locked} locked
                      </span>
                    </div>
                    <div className={s.locked}>
                      {Array.from({ length: locked }, (_, index) => (
                        <div key={index}>
                          <LockedFinding reportId={run.id} />
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
            <p className="muted">
              Expires {new Date(run.expires_at).toUTCString()}.
            </p>
          </div>
        );
      })}
      {phone && /^[1-9]\d{7,14}$/.test(phone) && (
        <aside className={s.consult}>
          <h2>Discuss your results with a tax adviser</h2>
          <a
            className="button"
            referrerPolicy="no-referrer"
            rel="noreferrer"
            href={
              "https://wa.me/" +
              phone +
              "?text=Hello%2C%20I%20would%20like%20to%20arrange%20a%20consultation."
            }
          >
            <MessageCircle />
            Connect on WhatsApp
          </a>
        </aside>
      )}
    </div>
  );
}
