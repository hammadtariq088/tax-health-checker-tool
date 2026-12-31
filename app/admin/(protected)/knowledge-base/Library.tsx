"use client";
import { useRef, useState, useEffect } from "react";
import {
  FileText,
  FolderOpen,
  Search,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { send } from "../../../../lib/client";
import { documents, type Entry, type DocumentList } from "./documents";
import s from "./knowledge.module.css";

type Result = { status?: Entry["status"]; error?: string };
type Notice = { ok: boolean; text: string };
const labels = {
  draft: "Draft · Pending indexing",
  processing: "Processing",
  ready: "Ready for review",
  approved: "Approved",
  archived: "Archived",
  failed: "Failed",
};
function fileSize(bytes: number | null) {
  if (bytes === null) return "Unknown";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return Math.round(bytes / 1024) + " KB";
  return (bytes / 1048576).toFixed(1) + " MB";
}

function upload(
  file: File,
  replace: string | undefined,
  onProgress: (fraction: number) => void,
) {
  const form = new FormData();
  form.set("file", file);
  if (replace) form.set("replace", replace);
  return new Promise<Result>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/admin");
    request.responseType = "json";
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    request.upload.onload = () => onProgress(1);
    request.onload = () => {
      if (request.status >= 200 && request.status < 300 && request.response?.ok)
        resolve(request.response);
      else
        reject(
          new Error(
            request.response?.error ||
              "Upload failed. Check the file and try again.",
          ),
        );
    };
    request.onerror = () =>
      reject(new Error("Connection lost. Refresh before trying again."));
    request.send(form);
  });
}

export default function Library({
  initial,
  enabled,
  pending,
}: {
  initial: DocumentList;
  enabled: boolean;
  pending: string[];
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const replacement = useRef<HTMLInputElement>(null);
  const replacing = useRef<Entry | null>(null);
  const [list, setList] = useState(initial);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    fraction: number;
    label: string;
  } | null>(null);
  const [messages, setMessages] = useState<Notice[]>([]);
  const [actionMessage, setActionMessage] = useState<Notice | null>(null);
  // Resume drafts queued while processing was off. The API claims each version
  // by timestamp, so two tabs cannot index the same draft concurrently.
  const resumed = useRef(false);
  useEffect(() => {
    if (!enabled || resumed.current || !pending.length) return;
    resumed.current = true;
    setBusy(true);
    void (async () => {
      const notices: Notice[] = [];
      for (const id of pending) {
        try {
          await send("admin", { action: "index", id });
        } catch (e) {
          notices.push({
            ok: false,
            text: e instanceof Error ? e.message : "Indexing failed.",
          });
          break;
        }
      }
      await refresh("", 1);
      setMessages(notices);
      setBusy(false);
    })();
  }, [enabled, pending]);
  async function refresh(search: string, page: number) {
    try {
      const next = await documents(search, page);
      setList(next);
      setFilter(search);
    } catch {
      setList((current) => ({ ...current, unavailable: true }));
    }
  }
  async function load(search: string, page: number) {
    if (busy) return;
    setBusy(true);
    setActionMessage(null);
    await refresh(search, page);
    setBusy(false);
  }
  async function add(files: File[], old?: Entry) {
    if (busy || !files.length) return;
    if (
      old &&
      !window.confirm(
        "Replace “" + old.title + "”? This will archive the previous version.",
      )
    )
      return;
    setBusy(true);
    setActionMessage(null);
    setMessages([]);
    for (const [index, file] of files.entries()) {
      const update = (fraction: number) =>
        setProgress({
          fraction: (index + fraction) / files.length,
          label:
            (fraction < 1 ? "Uploading" : "Processing") +
            " " +
            (index + 1) +
            " of " +
            files.length,
        });
      update(0);
      let notice: Notice;
      try {
        if (
          !/\.(pdf|docx)$/i.test(file.name) ||
          !file.size ||
          file.size > 10485760
        )
          throw new Error("Choose a non-empty PDF or DOCX up to 10 MB.");
        const { error, status } = await upload(file, old?.id, update);
        notice = {
          ok: !error && status !== "failed",
          text:
            file.name +
            " — Uploaded. " +
            (error || (status ? labels[status] : "")),
        };
      } catch (e) {
        notice = {
          ok: false,
          text:
            file.name +
            " — " +
            (e instanceof Error ? e.message : "Please try again."),
        };
      }
      setMessages((current) => [...current, notice]);
    }
    setProgress(null);
    setQuery("");
    await refresh("", 1);
    setBusy(false);
  }
  async function act(
    doc: Entry,
    action: "approve" | "index" | "delete" | "archive",
  ) {
    if (busy) return;
    if (
      action === "delete" &&
      !window.confirm(
        "Permanently delete “" + doc.title + "” and its indexed content?",
      )
    )
      return;
    if (
      action === "archive" &&
      !window.confirm("Withdraw this document from the active knowledge base?")
    )
      return;
    setBusy(true);
    setActionMessage({
      ok: true,
      text: action === "index" ? "Processing…" : "Saving…",
    });
    try {
      const { error, status } = await send<Result>("admin", {
        action,
        id: doc.id,
      });
      const success = {
        archive: "Document withdrawn.",
        delete: "Document deleted.",
        approve: "Document approved.",
        index: "Processing finished.",
      };
      setActionMessage({
        ok: !error && status !== "failed",
        text:
          error ||
          (status === "failed" ? "Processing failed." : success[action]),
      });
    } catch (e) {
      setActionMessage({
        ok: false,
        text: e instanceof Error ? e.message : "Please try again.",
      });
    }
    await refresh(filter, list.page);
    setBusy(false);
  }
  return (
    <div className="stack">
      <h1>Knowledge Base</h1>
      <section className={s.upload}>
        <h2>Upload Documents</h2>
        <div
          className={s.drop}
          data-dragging={dragging}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null))
              setDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            add(Array.from(e.dataTransfer.files));
          }}
        >
          <Upload size={24} aria-hidden />
          <div>
            <strong>Drag and drop files here</strong>
            <p>PDF or DOCX · Up to 10 MB per file</p>
          </div>
          <input
            aria-label="Choose documents"
            type="file"
            hidden
            multiple
            accept=".pdf,.docx"
            ref={chooser}
            disabled={busy}
            onChange={(e) => {
              add(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <button
            className="button"
            disabled={busy}
            onClick={() => chooser.current?.click()}
          >
            Browse files
          </button>
        </div>
        <p className={s.note}>
          <ShieldCheck size={17} />
          Upload reference material only. Keep returns and personal details out
          of this library.
        </p>
        {progress && (
          <div role="status" className={s.progress}>
            {progress.label}
            <progress
              max="1"
              value={progress.fraction}
              aria-label="Upload progress"
            />
          </div>
        )}
        <div aria-live="polite" className={s.messages}>
          {messages.map(({ ok, text }, i) => (
            <p key={i} data-error={!ok}>
              {text}
            </p>
          ))}
        </div>
      </section>
      <section className={s.library}>
        <header>
          <h2>
            Uploaded Documents {!list.unavailable && <span>{list.total}</span>}
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              load(query.trim(), 1);
            }}
          >
            <input
              aria-label="Search documents"
              placeholder="Search documents"
              type="search"
              value={query}
              maxLength={200}
              disabled={busy}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button disabled={busy} aria-label="Search">
              <Search size={17} />
            </button>
          </form>
        </header>
        <input
          type="file"
          aria-label="Replacement document"
          hidden
          accept=".pdf,.docx"
          ref={replacement}
          disabled={busy}
          onChange={(e) => {
            if (replacing.current)
              add(Array.from(e.target.files ?? []), replacing.current);
            replacing.current = null;
            e.target.value = "";
          }}
        />
        {actionMessage && (
          <p className={s.notice} data-error={!actionMessage.ok} role="status">
            {actionMessage.text}
          </p>
        )}
        {list.unavailable ? (
          <p role="alert" className={s.empty}>
            Couldn’t load documents. Refresh to try again.
          </p>
        ) : list.rows.length === 0 ? (
          <div className={s.empty}>
            <FolderOpen size={32} />
            <p>{filter ? "No matching documents." : "No documents yet."}</p>
            {filter && (
              <button
                disabled={busy}
                onClick={() => {
                  setQuery("");
                  load("", 1);
                }}
              >
                Clear search
              </button>
            )}
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                {[
                  "Document name",
                  "File type",
                  "File size",
                  "Upload date",
                  "Processing status",
                  "Actions",
                ].map((text) => (
                  <th key={text} scope="col">
                    {text}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {list.rows.map((doc) => {
                const url =
                  "/api/admin/document?id=" + encodeURIComponent(doc.id);
                return (
                  <tr key={doc.id}>
                    <th scope="row">
                      <FileText size={16} /> {doc.title}
                    </th>
                    <td data-label="File type">{doc.type}</td>
                    <td data-label="File size">{fileSize(doc.size)}</td>
                    <td data-label="Upload date">
                      {new Date(doc.created).toLocaleDateString("en-GB", {
                        timeZone: "Asia/Karachi",
                        dateStyle: "medium",
                      })}
                    </td>
                    <td data-label="Processing status">
                      <div>
                        <span className={s.badge} data-status={doc.status}>
                          {labels[doc.status]}
                        </span>
                        {doc.error && <p data-error="true">{doc.error}</p>}
                      </div>
                    </td>
                    <td>
                      <div className={s.actions}>
                        {doc.status !== "archived" && (
                          <>
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              View
                            </a>
                            <a href={url + "&download=1"} download>
                              Download
                            </a>
                            {["draft", "processing", "failed"].includes(
                              doc.status,
                            ) && (
                              <button
                                disabled={busy || !enabled}
                                onClick={() => act(doc, "index")}
                              >
                                Retry processing
                              </button>
                            )}
                            {doc.status === "ready" && (
                              <button
                                disabled={busy}
                                onClick={() => act(doc, "approve")}
                              >
                                Approve
                              </button>
                            )}
                            {doc.status === "approved" && (
                              <button
                                disabled={busy}
                                onClick={() => act(doc, "archive")}
                              >
                                Withdraw
                              </button>
                            )}
                            <button
                              disabled={busy}
                              onClick={() => {
                                replacing.current = doc;
                                replacement.current?.click();
                              }}
                            >
                              Replace
                            </button>
                          </>
                        )}
                        <button
                          disabled={busy}
                          className={s.danger}
                          onClick={() => act(doc, "delete")}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {list.pages > 1 && !list.unavailable && (
          <footer>
            <button
              disabled={busy || list.page === 1}
              onClick={() => load(filter, list.page - 1)}
            >
              Previous
            </button>
            <span>
              Page {list.page} of {list.pages}
            </span>
            <button
              disabled={busy || list.page >= list.pages}
              onClick={() => load(filter, list.page + 1)}
            >
              Next
            </button>
          </footer>
        )}
      </section>
    </div>
  );
}
