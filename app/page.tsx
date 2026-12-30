"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, FileCheck2, FileText, LockKeyhole, UploadCloud, X } from "lucide-react";
import s from "./checker.module.css";

type Selection = Pick<File, "name" | "size">;
const groups = [["Significant", 2, "#f98885"], ["Moderate", 2, "#ffce59"], ["Low", 1, "#5dd6b2"]] as const;

export default function Checker() {
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<Selection | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  function select(files: FileList | null) {
    if (!files?.length) return;
    const { name, size } = files[0];
    const problem = files.length > 1 ? "Select one return at a time." : !(/\.(pdf|docx)$/i.test(name)) ? "Choose a PDF or DOCX file." : size === 0 || size > 10485760 ? "Choose a non-empty file up to 10 MB." : "";
    setError(problem);
    setFile(problem ? null : { name, size });
  }
  return <>
    <div className={s.intro}>
      <div>
        <div className={s.label}>Individual income tax</div>
        <h1>Tax Return Health Checker</h1>
        <p>Preview the steps for reviewing a return and exploring potential issues.</p>
      </div>
      <span className={s.year}><CalendarDays size={17} /> Tax year 2026</span>
    </div>
    <div className={s.grid}>
      <section className={s.upload}>
        <h2>Select a tax return</h2>
        <p>Use a fictional file to try the upload screen.</p>
        <div className={s.drop} data-active={dragging}
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={e => { e.preventDefault(); setDragging(false); select(e.dataTransfer.files) }}>
          <input ref={picker} type="file" hidden aria-label="Choose a return" accept=".pdf,.docx"
            onChange={e => { select(e.target.files); e.target.value = "" }} />
          {file && <button type="button" className={s.remove} aria-label="Remove file" onClick={() => { setFile(null); picker.current?.focus() }}><X size={19} /></button>}
          <div className={s.mark}>{file ? <FileCheck2 size={32} /> : <UploadCloud size={34} strokeWidth={1.7} />}</div>
          <h3 aria-live="polite">{dragging ? "Drop your file here" : file ? file.name : "Drag and drop your return here"}</h3>
          <p>{file ? Math.ceil(file.size / 1024).toLocaleString("en-US") + " KB · Selected for preview" : "PDF or Word (.docx)  ·  Up to 10 MB"}</p>
          {error && <div role="alert" className={s.error}>{error}</div>}
          {file ? <Link className="button" href="/results">Preview sample report <ArrowRight size={17} /></Link> :
            <button className="button" type="button" onClick={() => picker.current?.click()}>Choose a file</button>}
        </div>
        <div className={s.note}><LockKeyhole size={16} />File contents are never read or uploaded in this preview.</div>
      </section>
      <aside className={s.summary}>
        <div className={s.overline}><FileText size={16} /> Sample report</div>
        <h2>What a report looks like</h2>
        <p>See how findings are grouped by risk and linked to supporting evidence.</p>
        <div className={s.visual}>
          <div className={s.ring} aria-label="5 findings"><div><strong>5</strong>findings</div></div>
          <ul>{groups.map(([label, count, color]) => <li key={label}><i style={{ backgroundColor: color }} />{label}<b>{count}</b></li>)}</ul>
        </div>
        <Link className={s.cta} href="/results">View sample report <ArrowRight size={18} /></Link>
        <small>Fictional data · No file needed</small>
      </aside>
    </div>
  </>
}
