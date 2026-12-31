// Run parsers in a disposable worker. Never post exceptions or parser output to the caller.
import { parentPort, workerData } from "node:worker_threads";
import { fromBufferPromise } from "yauzl";
import { XMLParser, XMLValidator } from "fast-xml-parser";

const { bytes, ext } = workerData;
const blocks = [];
let chars = 0;
class Invalid extends Error {}
function requireValid(test, message) {
  if (!test) throw new Invalid(message);
}
function add(location, text) {
  text = text.trim();
  if (!text) return;
  chars += text.length;
  requireValid(chars <= 250_000 && blocks.length < 5000, "tooLarge");
  requireValid(!text.includes("\0") && !text.includes("\uFFFD"), "damaged");
  blocks.push({ location, text });
}

async function pdf() {
  const { getDocument, VerbosityLevel } =
    await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: Uint8Array.from(bytes),
    stopAtErrors: true,
    useSystemFonts: false,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: VerbosityLevel.ERRORS,
  });
  try {
    const doc = await task.promise;
    requireValid(doc.numPages <= 100, "tooLarge");
    for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const stream = page.streamTextContent().getReader();
      let text = "",
        previous;
      while (true) {
        const { done, value } = await stream.read();
        if (done) break;
        for (const item of value.items) {
          if (typeof item.str !== "string") continue;
          if (previous && !previous.hasEOL) {
            const [, , , , x, y] = item.transform;
            if (Math.abs(y - previous.transform[5]) > 2) text += "\n";
            else if (x - previous.transform[4] - previous.width > 1)
              text += " ";
          }
          text += item.str + (item.hasEOL ? "\n" : "");
          requireValid(chars + text.length <= 250_000, "tooLarge");
          previous = item;
        }
      }
      requireValid(/[\p{L}\p{N}]/u.test(text), "scan");
      add("Page " + pageNo, text);
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
}

const parser = new XMLParser({
  preserveOrder: true,
  removeNSPrefix: true,
  ignoreAttributes: false,
  parseTagValue: false,
  trimValues: false,
  maxNestedTags: 64,
});

async function docx() {
  const zip = await fromBufferPromise(Buffer.from(bytes));
  requireValid(zip.entryCount <= 512, "tooLarge");
  const files = new Map();
  let total = 0;
  for await (const entry of zip.eachEntry()) {
    requireValid(!entry.isEncrypted(), "encrypted");
    total += entry.uncompressedSize;
    requireValid(total <= 32 * 1024 * 1024, "tooLarge");
    requireValid(!/vbaProject\.bin$/i.test(entry.fileName), "damaged");
    if (
      ![
        "word/document.xml",
        "[Content_Types].xml",
        "docProps/app.xml",
      ].includes(entry.fileName)
    )
      continue;
    requireValid(!files.has(entry.fileName), "damaged");
    requireValid(entry.uncompressedSize <= 6 * 1024 * 1024, "tooLarge");
    const parts = [];
    for await (const part of await zip.openReadStreamPromise(entry))
      parts.push(part);
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(parts),
    );
    requireValid(
      !/<!DOCTYPE|<!ENTITY/i.test(xml) && XMLValidator.validate(xml) === true,
      "damaged",
    );
    files.set(entry.fileName, xml);
  }
  const types = files.get("[Content_Types].xml") ?? "";
  requireValid(
    types.includes("/word/document.xml") &&
      types.includes(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
      ),
    "damaged",
  );
  const pages = files
    .get("docProps/app.xml")
    ?.match(/<Pages>\s*(\d+)\s*<\/Pages>/)?.[1];
  requireValid(!pages || Number(pages) <= 100, "tooLarge");
  const xml = files.get("word/document.xml");
  requireValid(xml, "damaged");
  const body = parser
    .parse(xml)
    .find((n) => n.document)
    ?.document.find((n) => n.body)?.body;
  requireValid(body, "damaged");
  let paragraph = 0,
    heading = 0,
    table = 0,
    breaks = 0;
  function read(nodes) {
    let out = "";
    for (const n of nodes) {
      const key = Object.keys(n)[0];
      if (key === "t") out += n.t.map((t) => t["#text"] ?? "").join("");
      else if (key === "tab") out += "\t";
      else if (
        key === "br" ||
        key === "cr" ||
        key === "lastRenderedPageBreak"
      ) {
        if (key === "lastRenderedPageBreak" || n[":@"]?.["@_type"] === "page")
          breaks++;
        out += "\n";
      } else if (
        ["r", "hyperlink", "sdt", "sdtContent", "ins", "smartTag"].includes(key)
      )
        out += read(n[key]);
    }
    return out;
  }
  function collect(nodes) {
    for (const n of nodes) {
      if (n.p) {
        const style = n.p.find((x) => x.pPr)?.pPr.find((x) => x.pStyle)?.[
          ":@"
        ]?.["@_val"];
        if (/^Heading\s*\d+$/i.test(style)) heading++;
        add(
          (heading ? "Heading " + heading + " · " : "") +
            "Paragraph " +
            ++paragraph,
          read(n.p),
        );
      } else if (n.tbl) {
        table++;
        let row = 0;
        for (const tr of n.tbl.filter((t) => t.tr)) {
          const cells = tr.tr
            .filter((t) => t.tc)
            .map((t) =>
              t.tc
                .filter((p) => p.p)
                .map((p) => read(p.p))
                .join(" ")
                .trim(),
            );
          add("Table " + table + " · Row " + ++row, cells.join("\t"));
        }
      } else if (n.sdt) collect(n.sdt);
      else if (n.sdtContent) collect(n.sdtContent);
    }
  }
  collect(body);
  requireValid(breaks < 100, "tooLarge");
  requireValid(blocks.length > 0, "scan");
}

try {
  await (ext === "pdf" ? pdf() : docx());
  parentPort.postMessage({ blocks });
} catch (err) {
  const problem =
    err instanceof Invalid
      ? err.message
      : err.name === "PasswordException"
        ? "encrypted"
        : "damaged";
  parentPort.postMessage({ problem });
}
