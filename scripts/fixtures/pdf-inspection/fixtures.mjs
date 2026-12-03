import { deflateSync } from "node:zlib";

// Authored synthetic PDF syntax and fictional business content, not vendor exports.
export function stream(bytes, dictionary = "") {
  return Buffer.concat([Buffer.from(`<< /Length ${bytes.length} ${dictionary} >>\nstream\n`), bytes, Buffer.from("\nendstream")]);
}
export function pdf({ catalog = "", page = "", content, extra = [], resources = "" } = {}) {
  const objects = [Buffer.from(`<< /Type /Catalog /Pages 2 0 R ${catalog} >>`),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> ${resources} >> /Contents 4 0 R ${page} >>`),
    content ?? stream(Buffer.from("BT /F1 18 Tf 72 700 Td (Fictional Juniper Cleaning welcome packet) Tj ET")),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"), ...extra.map(value => Buffer.isBuffer(value) ? value : Buffer.from(value))];
  const header = Buffer.from("%PDF-1.4\n");
  let position = header.length;
  const offsets = [];
  const body = objects.map((object, index) => { offsets.push(position); const data = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]); position += data.length; return data; });
  return Buffer.concat([header, ...body, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\nstartxref\n${position}\n%%EOF\n`)]);
}
export async function fixtures() {
  const { default: sharp } = await import("sharp");
  const image = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#0D7568" } }).jpeg().toBuffer();
  return [
    ["fictional-welcome-packet", pdf(), "passed", null],
    ["fictional-vector-brochure", pdf({ content: stream(deflateSync(Buffer.from("0 .4 .3 rg 50 50 400 100 re f")), "/Filter /FlateDecode") }), "passed", null],
    ["fictional-image-guide", pdf({ resources: "/XObject << /Photo 6 0 R >>", content: stream(Buffer.from("q 200 0 0 200 50 50 cm /Photo Do Q")), extra: [stream(image, "/Type /XObject /Subtype /Image /Width 32 /Height 32 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode")] }), "passed", null],
    ["https-link", pdf({ page: "/Annots [<< /Type /Annot /Subtype /Link /Rect [0 0 100 100] /A << /S /URI /URI (https://example.test/welcome) >> >>]" }), "rejected", "UNSUPPORTED_FEATURE"],
    ["email-link", pdf({ catalog: "/A << /S /URI /URI (mailto:fictional@example.test) >>" }), "rejected", "UNSUPPORTED_FEATURE"],
    ["empty-annotations", pdf({ page: "/Annots []" }), "rejected", "UNSUPPORTED_FEATURE"],
    ["basic-form", pdf({ catalog: "/AcroForm << /Fields [] >>" }), "rejected", "UNSUPPORTED_FORM"],
    ["internal-navigation", pdf({ catalog: "/A << /S /GoTo /D [3 0 R /Fit] >>" }), "rejected", "UNSUPPORTED_FEATURE"],
    ["script-action", pdf({ catalog: "/OpenAction << /S /JavaScript /JS (fictional_script) >>" }), "rejected", "ACTIVE_CONTENT"],
    ["embedded-file", pdf({ catalog: "/AF [6 0 R]", extra: ["<< /Type /Filespec /F (fictional.txt) /EF << /F 7 0 R >> >>", stream(Buffer.from("Fictional attachment"), "/Type /EmbeddedFile")] }), "rejected", "EMBEDDED_FILES"],
    ["external-reference-rule", pdf({ catalog: "/GoToR (fictional.pdf)" }), "rejected", "UNSAFE_REFERENCE"],
    ["malformed", Buffer.from("%PDF-1.4\nNot a PDF\n%%EOF\n"), "rejected", "MALFORMED_PDF"],
    ["bad-header", Buffer.from("not a pdf"), "rejected", "MALFORMED_PDF"],
    ["decoded-output-budget", pdf({ content: stream(deflateSync(Buffer.alloc(20 * 1024 * 1024, 32)), "/Filter /FlateDecode") }), "rejected", "DOCUMENT_LIMIT"],
    ["over-input-budget", Buffer.alloc(15 * 1024 * 1024 + 1, 32), "rejected", "DOCUMENT_LIMIT"],
    ["parser-nesting-budget", pdf({ catalog: `/FictionalNested ${"[".repeat(60)} 0 ${"]".repeat(60)}` }), "rejected", "DOCUMENT_LIMIT"],
    ["parser-container-budget", pdf({ catalog: `/FictionalContainer [${"(fictional) ".repeat(12001)}]` }), "rejected", "DOCUMENT_LIMIT"],
  ].map(([name, bytes, status, reason]) => ({ name, bytes, status, reason }));
}
