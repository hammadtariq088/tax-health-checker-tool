"use client";

import { useRef, useState } from "react";
import { FileText, FolderOpen, Plus, Search, ShieldCheck, Trash2, Upload } from "lucide-react";
import styles from "./knowledge.module.css";

type Entry = {
  id: number;
  name: string;
  size: number;
  year: number;
  status: "Draft" | "Approved";
};

const years = Array.from({ length: 100 }, (_, index) => 2000 + index);
const examples = [
  { name: "Sample guide.pdf", size: 420000 },
  { name: "Sample checklist.docx", size: 68000 },
];

function fileSize(size: number) {
  if (size < 1024) return size + " B";
  if (size < 1048576) return Math.round(size / 1024) + " KB";
  return (size / 1048576).toFixed(1) + " MB";
}

export default function KnowledgeBase() {
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(1);
  const [dragging, setDragging] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  function addFiles(files: Pick<File, "name" | "size">[]) {
    const issues: string[] = [];
    const added: Entry[] = [];
    for (const { name, size } of files) {
      if (!/\.(pdf|docx)$/i.test(name)) issues.push(`${name} must be a PDF or DOCX file.`);
      else if (size > 10 * 1024 * 1024) issues.push(`${name} exceeds 10 MB.`);
      else if (!size) issues.push(`${name} is empty.`);
      else added.push({ id: nextId.current++, name, size, year: 2026, status: "Draft" });
    }
    setErrors(issues);
    if (added.length) {
      setEntries(previous => [...added, ...previous]);
      setQuery("");
    }
  }

  function edit(id: number, changes: Partial<Pick<Entry, "status" | "year">>) {
    setEntries(previous => previous.map(entry => entry.id === id ? { ...entry, ...changes } : entry));
  }

  const visible = entries.filter(entry =>
    `${entry.name} ${entry.year} ${entry.status}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className={styles.page}>
      <header>
        <span className="eyebrow">Admin preview</span>
        <h1>Knowledge base</h1>
        <p className="muted">Organise reference documents by tax year and review status.</p>
      </header>

      <section className={styles.card} aria-label="Add documents">
        <div
          className={styles.drop}
          data-dragging={dragging}
          onDragOver={event => { event.preventDefault(); setDragging(true); }}
          onDragLeave={event => {
            if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragging(false);
          }}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            addFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <div className={styles.icon}><Upload size={24} aria-hidden /></div>
          <div>
            <h2>{dragging ? "Drop to add documents" : "Drag and drop documents here"}</h2>
            <p>PDF or DOCX · Up to 10 MB per file</p>
          </div>
          <input
            hidden multiple type="file" accept=".pdf,.docx" ref={input}
            aria-label="Choose documents"
            onChange={event => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <button className="button" onClick={() => input.current?.click()}>Browse files</button>
        </div>
        {errors.length > 0 && (
          <ul role="alert" className={styles.errors}>
            {errors.map((error, i) => <li key={i}>{error}</li>)}
          </ul>
        )}
        <p className={styles.note}>
          <ShieldCheck size={19} aria-hidden />
          Only file names, sizes, years and statuses appear in this preview. File contents stay unread on your device. Refreshing clears all entries.
        </p>
      </section>

      <section className={styles.library} aria-labelledby="documents">
        <div className={styles.toolbar}>
          <h2 id="documents">Documents <span aria-live="polite">{entries.length}</span></h2>
          <label className={styles.search}>
            <Search size={18} aria-hidden />
            <input type="search" disabled={!entries.length} placeholder="Search by name, year or status" aria-label="Search by name, year or status"
              value={query} onChange={event => setQuery(event.target.value)} />
          </label>
        </div>
        {visible.length === 0 ? (
          <div className={styles.empty}>
            <FolderOpen size={36} strokeWidth={1.6} aria-hidden />
            {entries.length ? (
              <>
                <h3>No matching documents</h3>
                <button className="button secondary" onClick={() => setQuery("")}>Clear search</button>
              </>
            ) : (
              <>
                <h3>No documents yet</h3>
                <p>Add files above or try two sample entries. Each starts as a draft.</p>
                <button className="button secondary" onClick={() => addFiles(examples)}>
                  <Plus size={17} aria-hidden /> Add sample entries
                </button>
              </>
            )}
          </div>
        ) : (
          <ul className={styles.rows}>
            {visible.map(entry => (
              <li key={entry.id} className={styles.row}>
                <div className={styles.file}>
                  <FileText size={23} aria-hidden />
                  <div><strong>{entry.name}</strong><small>{fileSize(entry.size)}</small></div>
                </div>
                <label>Tax year
                  <select aria-label={`Tax year for ${entry.name}`} value={entry.year}
                    onChange={event => edit(entry.id, { year: Number(event.target.value), status: "Draft" })}>
                    {years.map(year => <option key={year}>{year}</option>)}
                  </select>
                </label>
                <label>Status
                  <select aria-label={`Status for ${entry.name}`} value={entry.status}
                    data-approved={entry.status === "Approved"}
                    onChange={event => edit(entry.id, { status: event.target.value as Entry["status"] })}>
                    <option>Draft</option>
                    <option>Approved</option>
                  </select>
                </label>
                <button className={styles.remove} title="Remove entry" aria-label={`Remove ${entry.name}`}
                  onClick={() => {
                    if (entries.length === 1) setQuery("");
                    setEntries(previous => previous.filter(item => item.id !== entry.id));
                  }}>
                  <Trash2 size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {entries.length > 0 && <p className={styles.hint}>Changing the tax year returns an entry to draft. Approval is for preview only.</p>}
    </div>
  );
}
