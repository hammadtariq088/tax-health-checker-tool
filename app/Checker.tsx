"use client";
import { useRef, useState, useEffect } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  FileCheck2,
  FileText,
  LockKeyhole,
  UploadCloud,
  X,
} from "lucide-react";
import s from "./checker.module.css";

import { send } from "../lib/client";
const groups = [
  ["Significant", 2, "#f98885"],
  ["Moderate", 2, "#ffce59"],
  ["Low", 1, "#5dd6b2"],
] as const;

export default function Checker({
  mode,
  hours,
  demo,
}: {
  mode: string;
  hours: number;
  demo: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [consent, setConsent] = useState(false);

  async function run() {
    if (!file || busy) return;
    if (mode === "disabled") {
      setError("Processing is disabled. Your file stayed on this device.");
      return;
    }
    if (!consent) return;
    setBusy(true);
    setError("");
    const form = new FormData();
    form.set("file", file);
    form.set("consent", "yes");
    if (mode === "synthetic") form.set("synthetic", "yes");
    try {
      await send("review", form);
      location.assign("/results");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Review failed.");
      setBusy(false);
    }
  }
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  function select(files: FileList | null) {
    if (busy || !files?.length) return;
    const { name, size } = files[0];
    const problem =
      files.length > 1
        ? "Select one return at a time."
        : !/\.(pdf|docx)$/i.test(name)
          ? "Choose a PDF or DOCX file."
          : size === 0 || size > 10485760
            ? "Choose a non-empty file up to 10 MB."
            : "";
    setError(problem);
    setConsent(false);
    setFile(problem ? null : files[0]);
  }
  return (
    <>
      <div className={s.intro}>
        <div>
          <h1>Tax Return Health Checker</h1>
          <p>Review an individual Pakistan return against approved guidance.</p>
        </div>
        <span className={s.year}>
          <CalendarDays size={17} /> Pakistan · Individual
        </span>
      </div>
      <div className={s.grid}>
        <section className={s.upload}>
          <h2>Select a tax return</h2>
          <p>
            {mode === "synthetic"
              ? "Local testing only. Use synthetic files."
              : mode === "disabled"
                ? "Try file selection with a synthetic file. Processing is disabled."
                : "Choose a searchable PDF or Word document. We detect the tax year from your return."}
          </p>
          <div
            className={s.drop}
            data-active={dragging}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              select(e.dataTransfer.files);
            }}
          >
            <input
              ref={picker}
              disabled={!mounted || busy}
              type="file"
              hidden
              aria-label="Choose a return"
              accept=".pdf,.docx"
              onChange={(e) => {
                select(e.target.files);
                e.target.value = "";
              }}
            />
            {file && !busy && (
              <button
                type="button"
                className={s.remove}
                aria-label="Remove file"
                onClick={() => {
                  setFile(null);
                  setError("");
                  setConsent(false);
                  picker.current?.focus();
                }}
              >
                <X size={19} />
              </button>
            )}
            <div className={s.mark}>
              {file ? (
                <FileCheck2 size={32} />
              ) : (
                <UploadCloud size={34} strokeWidth={1.7} />
              )}
            </div>
            <h3 aria-live="polite">
              {dragging
                ? "Drop your file here"
                : file
                  ? file.name
                  : "Drag and drop your return here"}
            </h3>
            <p>
              {file
                ? Math.ceil(file.size / 1024).toLocaleString("en-US") +
                  " KB · Selected"
                : "PDF or Word (.docx)  ·  Up to 10 MB"}
            </p>
            {error && (
              <div role="alert" className={s.error}>
                {error}
              </div>
            )}
            {file ? (
              <>
                {mode !== "disabled" && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                      />{" "}
                      {mode === "synthetic"
                        ? "I confirm this is synthetic data. "
                        : ""}
                      I consent to private extraction and storing derived
                      results for {hours} hours.
                    </label>
                    <br />
                  </>
                )}
                <button
                  disabled={(mode !== "disabled" && !consent) || busy}
                  className="button"
                  onClick={run}
                >
                  {busy ? "Processing…" : "Review return"}{" "}
                  <ArrowRight size={17} />
                </button>
              </>
            ) : (
              <button
                className="button"
                disabled={!mounted}
                type="button"
                onClick={() => picker.current?.click()}
              >
                Choose a file
              </button>
            )}
          </div>
          <div className={s.note}>
            <LockKeyhole size={16} />
            Raw returns are discarded after extraction. View or delete your
            report on this browser until it expires. Clearing site cookies
            removes access.
          </div>
        </section>
        <aside className={s.summary}>
          {demo ? (
            <>
              <div className={s.overline}>
                <FileText size={16} /> Sample report
              </div>
              <h2>What a report looks like</h2>
              <p>
                See how findings are grouped by risk and linked to supporting
                evidence.
              </p>
              <div className={s.visual}>
                <div className={s.ring} aria-label="5 findings">
                  <div>
                    <strong>5</strong>findings
                  </div>
                </div>
                <ul>
                  {groups.map(([label, count, color]) => (
                    <li key={label}>
                      <i style={{ backgroundColor: color }} />
                      {label}
                      <b>{count}</b>
                    </li>
                  ))}
                </ul>
              </div>
              <Link className={s.cta} href="/demo">
                View sample report <ArrowRight size={18} />
              </Link>
              <small>Fictional data · No file needed</small>
            </>
          ) : (
            <>
              <div className={s.overline}>
                <FileText size={16} />
                Your report
              </div>
              <h2>Review findings with evidence</h2>
              <p>
                Each verified finding links a return field to an approved
                reference. Incomplete checks are marked for manual review.
              </p>
              <div className={s.visual}>
                <ul>
                  {groups.map(([name, , color]) => (
                    <li key={name}>
                      <i style={{ backgroundColor: color }} />
                      {name}
                    </li>
                  ))}
                </ul>
              </div>
              <Link className={s.cta} href="/results">
                View reports <ArrowRight size={18} />
              </Link>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
