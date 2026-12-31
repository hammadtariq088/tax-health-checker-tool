"use client";
import { useState } from "react";
import { Copy, Download, MessageCircle, Trash2 } from "lucide-react";
import { send } from "../../../../lib/client";
import {
  emptyFilter,
  pageSize,
  stages,
  type Lead,
  type Filter,
  type LeadPage,
} from "../../../api/leads/types";
import s from "./leads.module.css";

const pk = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Karachi",
});
const dateText = (row: Lead) => pk.format(new Date(row.created_at));
function saveCSV(rows: Lead[]) {
  function quote(value: string) {
    const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  }
  const lines = rows.map((r) =>
    [r.whatsapp_number, r.source, dateText(r), r.status].map(quote).join(","),
  );
  const blob = new Blob(
    [
      "\uFEFFWhatsApp number,Source,Submitted (PKT),Status\r\n",
      lines.join("\r\n"),
    ],
    { type: "text/csv;charset=utf-8" },
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "whatsapp-leads.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function Leads({ initial }: { initial: LeadPage }) {
  const [results, setResults] = useState(initial);
  const [filters, setFilters] = useState(emptyFilter);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const pages = Math.max(1, Math.ceil(results.total / pageSize));
  async function perform(work: () => Promise<void>) {
    if (busy) return;
    setFeedback("");
    setBusy(true);
    try {
      await work();
    } catch {
      setFeedback("Action failed. Refresh the page and try again.");
    } finally {
      setBusy(false);
    }
  }
  async function load(next: number, query: Filter = filters) {
    const fetchPage = (page: number) =>
      send<LeadPage>("leads/manage", { action: "list", ...query, page });
    let data = await fetchPage(next);
    if (next > 1 && !data.rows.length) {
      next = Math.max(1, Math.ceil(data.total / pageSize));
      data = await fetchPage(next);
    }
    setResults(data);
    setPage(next);
    setFilters(query);
  }
  async function exportLeads() {
    const rows: Lead[] = [];
    for (let current = 1; ; current++) {
      const chunk = await send<LeadPage>("leads/manage", {
        action: "list",
        ...filters,
        page: current,
        export: true,
      });
      if (!chunk.rows.length) break;
      rows.push(...chunk.rows);
      if (rows.length >= chunk.total) break;
    }
    saveCSV(rows);
  }
  return (
    <div className={s.page}>
      <header className={s.header}>
        <div>
          <h1>WhatsApp Leads</h1>
          <p>Manage consultation requests and follow up with visitors.</p>
        </div>
        <button
          className="button secondary"
          disabled={busy || !results.total}
          onClick={() => perform(exportLeads)}
        >
          <Download size={17} />
          Export CSV
        </button>
      </header>
      <section className={s.panel} aria-busy={busy}>
        <form
          method="post"
          className={s.filters}
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const query = {
              phone: String(fields.get("phone")),
              date: String(fields.get("date")),
              status: String(fields.get("status")),
            };
            void perform(() => load(1, query));
          }}
        >
          <label>
            Phone number
            <input
              type="search"
              name="phone"
              maxLength={32}
              placeholder="Search by number"
            />
          </label>
          <label>
            Status
            <select name="status">
              <option value="">All statuses</option>
              {stages.map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </label>
          <label>
            Submission date (PKT)
            <input name="date" type="date" />
          </label>
          <button className="button" disabled={busy}>
            Search
          </button>
          <button
            type="reset"
            className="button secondary"
            disabled={busy}
            onClick={() => perform(() => load(1, emptyFilter))}
          >
            Reset
          </button>
        </form>
        <div className={s.feedback} role="status">
          {busy ? "Working…" : feedback || results.total + " requests"}
        </div>
        <table className={s.table}>
          <thead>
            <tr>
              <th>WhatsApp number</th>
              <th>Source</th>
              <th>Submitted (PKT)</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {results.rows.map((row) => (
              <tr key={row.id}>
                <td data-label="WhatsApp">
                  <strong>{row.whatsapp_number}</strong>
                </td>
                <td data-label="Source">{row.source}</td>
                <td data-label="Submitted (PKT)">
                  <time dateTime={row.created_at}>{dateText(row)}</time>
                </td>
                <td data-label="Status">
                  <select
                    value={row.status}
                    disabled={busy}
                    aria-label={"Status for " + row.whatsapp_number}
                    onChange={(e) => {
                      const status = e.currentTarget.value;
                      void perform(async () => {
                        await send("leads/manage", {
                          action: "update",
                          id: row.id,
                          status,
                        });
                        await load(page);
                        setFeedback("Status updated.");
                      });
                    }}
                  >
                    {stages.map((stage) => (
                      <option key={stage}>{stage}</option>
                    ))}
                  </select>
                </td>
                <td data-label="Actions">
                  <div className={s.actions}>
                    <button
                      title="Copy number"
                      aria-label="Copy number"
                      disabled={busy}
                      onClick={() =>
                        perform(async () => {
                          await navigator.clipboard.writeText(
                            row.whatsapp_number,
                          );
                          setFeedback("Phone number copied.");
                        })
                      }
                    >
                      <Copy size={16} />
                    </button>
                    <a
                      title="Open WhatsApp chat"
                      aria-label="Open WhatsApp chat"
                      href={"https://wa.me/" + row.whatsapp_number.slice(1)}
                      target="_blank"
                      rel="noopener noreferrer"
                      referrerPolicy="no-referrer"
                    >
                      <MessageCircle size={17} />
                    </a>
                    <button
                      title="Delete lead"
                      aria-label="Delete lead"
                      disabled={busy}
                      onClick={() => {
                        if (!confirm("Delete this lead permanently?")) return;
                        void perform(async () => {
                          await send("leads/manage", {
                            action: "delete",
                            id: row.id,
                          });
                          await load(page);
                          setFeedback("Lead deleted.");
                        });
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!results.rows.length && <p className={s.empty}>No leads found.</p>}
        <footer className={s.footer}>
          <button
            disabled={busy || page <= 1}
            className="button secondary"
            onClick={() => perform(() => load(page - 1))}
          >
            Previous
          </button>
          <span>
            Page {page} of {pages}
          </span>
          <button
            disabled={busy || page >= pages}
            className="button secondary"
            onClick={() => perform(() => load(page + 1))}
          >
            Next
          </button>
        </footer>
      </section>
    </div>
  );
}
