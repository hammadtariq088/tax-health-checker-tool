"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  ArrowRight, ChevronDown, ClipboardList, CloudUpload, FileCheck2,
  FileText, Info, LockKeyhole, MessageCircle, ReceiptText, ShieldAlert,
  ShieldCheck, TriangleAlert, Wallet, X,
} from "lucide-react";
import styles from "./results.module.css";

const levels = [
  { label: "Significant", icon: ShieldAlert, tone: styles.high },
  { label: "Moderate", icon: TriangleAlert, tone: styles.medium },
  { label: "Low", icon: ShieldCheck, tone: styles.low },
];

const findings = [
  {
    title: "Wealth reconciliation", icon: Wallet, level: 0,
    action: "Compare the change in wealth with declared income and other funds.",
    evidence: "The wealth statement shows an unreconciled amount of PKR 120,000.",
    page: 6, block: 8,
  },
  {
    title: "Withholding tax mismatch", icon: ReceiptText, level: 1,
    action: "Check the claimed tax credits against your withholding records.",
    evidence: "The return claims PKR 42,500. The records show PKR 40,000, a difference of PKR 2,500.",
    page: 3, block: 14,
  },
  {
    title: "Personal expenses", icon: ClipboardList, level: 2,
    action: "Review the zero amount recorded for personal expenses.",
    evidence: "The personal expenses section lists total expenses of PKR 0 for the year.",
    page: 5, block: 19,
  },
];

const scenarios = [
  { label: "All checks", checked: 5, visible: 3, locked: [0, 1] },
  { label: "Partial results", checked: 3, visible: 2, locked: [] },
  { label: "No findings", checked: 5, visible: 0, locked: [] },
];

function Badge({ level }: { level: number }) {
  return <span className={`${styles.badge} ${levels[level].tone}`}>{levels[level].label}</span>;
}

export default function Results() {
  const [scenario, setScenario] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const { checked, visible, locked } = scenarios[scenario];
  const shown = findings.slice(0, visible);
  const risks = [...shown.map(item => item.level), ...locked];

  return (
    <div className={styles.results}>
      <div className={styles.heading}>
        <div>
          <h1>Your Return Health Check</h1>
          <p>Fictional sample data only. No return has been analysed.</p>
        </div>
        <div className={styles.file}>
          <span className={styles.tile}><FileText size={19} /></span>
          <div><strong>Sample-Return.pdf</strong><span>Tax Year 2026 · Individual</span></div>
          <Link href="/"><CloudUpload size={17} />New scan</Link>
        </div>
      </div>

      <div className={styles.summary} role="status" aria-atomic="true">
        <div className={styles.total}>
          <strong>{risks.length}</strong>
          <div>Potential risk areas<span>{checked} of 5 checks completed</span></div>
        </div>
        {levels.map(({ label, icon: Icon, tone }, index) => (
          <div className={styles.count} key={label}>
            <span className={`${styles.tile} ${tone}`}><Icon size={25} /></span>
            <div><strong>{risks.filter(level => level === index).length}</strong>{label} risk</div>
          </div>
        ))}
      </div>

      <section>
        <div className={styles.row}>
          <h2>Your scan results</h2>
          {risks.length > 0 && <span>{visible} of {risks.length} findings available</span>}
        </div>
        {checked < 5 && <p className={styles.notice}>Two checks are incomplete because the sample is missing asset totals and payment records.</p>}
        {visible === 0 ? (
          <div className={styles.clear}>
            <ShieldCheck size={30} />
            <div><strong>No potential risks flagged</strong><p>All five sample checks were clear. Other issues may still exist.</p></div>
          </div>
        ) : (
          <div className={styles.cards} key={scenario}>
            {shown.map(({ title, icon: Icon, level, action, evidence, page, block }) => (
              <article key={title}>
                <div className={styles.row}>
                  <span className={`${styles.tile} ${levels[level].tone}`}><Icon size={21} /></span>
                  <Badge level={level} />
                </div>
                <h3>{title}</h3>
                <p>{action}</p>
                <details>
                  <summary>
                    <span>View evidence</span><span>Hide evidence</span>
                    <span className={styles.sr}> for {title}</span><ChevronDown size={15} />
                  </summary>
                  <div className={styles.evidence}>
                    <p>{evidence}</p>
                    <span>Sample-Return.pdf · Page {page}</span>
                    <span>Sample-Guidance.docx · Block {block}</span>
                  </div>
                </details>
              </article>
            ))}
          </div>
        )}
      </section>

      {locked.length > 0 && (
        <section>
          <div className={styles.row}><h2 className={styles.subheading}>Additional findings</h2><span>{locked.length} locked</span></div>
          <div className={styles.locked}>
            {locked.map(level => (
              <div key={level}>
                <span className={styles.lock}><LockKeyhole size={15} />Finding locked</span>
                <Badge level={level} />
              </div>
            ))}
          </div>
        </section>
      )}

      <aside className={styles.consult}>
        <span className={styles.tile}><FileCheck2 size={27} /></span>
        <div>
          <h2>Discuss your results with a tax adviser</h2>
          <p>{locked.length ? "Ask about all five findings and what to review next." : "Ask about your return and what to review next."}</p>
        </div>
        <button className="button" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog">
          <MessageCircle size={19} />Connect on WhatsApp<ArrowRight size={18} />
        </button>
      </aside>
      <div className={styles.bottom}>
        <p><Info size={15} />Potential risks do not confirm a tax liability.</p>
        <label>Sample scenario
          <select value={scenario} onChange={event => setScenario(Number(event.target.value))}>
            {scenarios.map(({ label }, index) => <option key={label} value={index}>{label}</option>)}
          </select>
        </label>
      </div>

      <dialog className={styles.dialog} ref={dialog} aria-labelledby="preview-title">
        <div className={styles.row}>
          <h2 id="preview-title">WhatsApp preview</h2>
          <button aria-label="Close preview" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        <blockquote>Hello Tax Support Hub, I’d like to arrange a consultation about my individual income tax return. When is an adviser available?</blockquote>
        <p>This demo only previews the enquiry. No message, document or results will be sent.</p>
        <button className="button" onClick={() => dialog.current?.close()}>Back to results</button>
      </dialog>
    </div>
  );
}
