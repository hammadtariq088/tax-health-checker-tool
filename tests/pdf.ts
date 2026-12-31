export function pdf(lines: string[]) {
  const stream =
    "BT /F1 12 Tf 60 720 Td " +
    lines.map((line) => "(" + line + ") Tj 0 -20 Td").join(" ") +
    " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let content = "%PDF-1.4\n";
  let xref = "xref\n0 6\n0000000000 65535 f \n";
  for (const [i, obj] of objects.entries()) {
    xref += String(content.length).padStart(10, "0") + " 00000 n \n";
    content += i + 1 + " 0 obj\n" + obj + "\nendobj\n";
  }
  return Buffer.from(
    content +
      xref +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
      content.length +
      "\n%%EOF",
  );
}
