import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { expect, it } from "vitest";
import { pdfPublicationPolicy } from "../api/_pdfPublicationPolicy";
import { PDF_LIMITS } from "./lib/micrositePdfContract";

const qpdf = process.env.SCRUB_TEST_QPDF;
const python = process.env.SCRUB_TEST_PYTHON;
const MiB = 1024 * 1024;

function pdf(pages: Buffer[], image?: Buffer, annotations = false, size?: number) {
  const stream = (bytes: Buffer, dictionary = "") => Buffer.concat([
    Buffer.from(`<< /Length ${bytes.length} ${dictionary} >>\nstream\n`), bytes, Buffer.from("\nendstream"),
  ]);
  const items = [Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from(`<< /Type /Pages /Kids [${pages.map((_, index) => `${4 + index * (image ? 3 : 2)} 0 R`).join(" ")}] /Count ${pages.length} >>`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")];
  for (const page of pages) {
    const content = items.length + 2;
    items.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> ${image ? `/XObject << /Photo ${content + 1} 0 R >>` : ""} >> /Contents ${content} 0 R ${annotations ? "/Annots []" : ""} >>`));
    items.push(stream(page));
    if (image) items.push(stream(image, "/Type /XObject /Subtype /Image /Width 512 /Height 512 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode"));
  }
  const head = Buffer.from("%PDF-1.4\n");
  const body = items.map((item, index) => Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), item, Buffer.from("\nendobj\n")]));
  let cursor = head.length;
  const offsets = body.map((item) => {
    const offset = cursor;
    cursor += item.length;
    return offset;
  });
  const trailer = (xref: number) => Buffer.from(`xref\n0 ${items.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${items.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  // Whitespace between the last object and xref aligns a realistic image-heavy
  // fixture with the exact admission boundary without modifying image streams.
  if (!size) return Buffer.concat([head, ...body, trailer(cursor)]);
  const filler = size - cursor - trailer(size - trailer(cursor).length).length;
  if (filler < 0) throw new Error("Fixture does not fit");
  return Buffer.concat([head, ...body, Buffer.alloc(filler, 0x20), trailer(cursor + filler)]);
}

it.skipIf(!qpdf || !python)("checks real QPDF 12.4.2 and the guest policy against synthetic business PDFs", async () => {
  const directory = mkdtempSync(join(tmpdir(), "scrub-pdf-policy-"));
  const input = join(directory, "document.pdf");
  const policy = join(directory, "policy.py");
  try {
    expect(execFileSync(qpdf!, ["--version"], { encoding: "utf8" })).toMatch(/^qpdf version 12\.4\.2\b/);
    // Portable harness: keep the real inspection arguments and Python policy,
    // substitute local paths and Python's timeout for the Linux process wrapper.
    const localPolicy = pdfPublicationPolicy
      .replace("QPDF = '/vercel/pdf-deps/bin/qpdf'", `QPDF = ${JSON.stringify(qpdf)}`)
      .replace("INPUT = Path('/vercel/input.pdf')", `INPUT = Path(${JSON.stringify(input)})`)
      .replace(/\['timeout', '--kill-after=1s', '4s', 'prlimit', '--as=268435456', '--cpu=3',\s+'--fsize=25165824', '--nofile=32', '--core=0', '--', QPDF,/, "[QPDF,")
      .replace("stdout=stdout, stderr=stderr, check=False,", "stdout=stdout, stderr=stderr, check=False, timeout=4,");
    expect(localPolicy).not.toContain("'prlimit'");
    writeFileSync(policy, localPolicy);
    const check = (name: string, data: Buffer, outcome: string) => {
      writeFileSync(input, data);
      const started = performance.now();
      expect(JSON.parse(execFileSync(python!, [policy], { encoding: "utf8", timeout: 12_000 })).status, name).toBe(outcome);
      if (process.env.SCRUB_TEST_PDF_TIMINGS === "true") {
        console.info(`${name}: ${data.length} bytes, ${Math.round(performance.now() - started)} ms`);
      }
    };
    const text = Buffer.from("BT /F1 18 Tf 72 700 Td (Synthetic welcome guide) Tj ET");
    const fullPage = Buffer.from("q 468 0 0 468 72 160 cm /Photo Do Q\n" + text);
    const pixels = Buffer.alloc(512 * 512 * 3);
    let seed = 83;
    for (let index = 0; index < pixels.length; index++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      pixels[index] = seed >>> 24;
    }
    const jpeg = await sharp(pixels, { raw: { width: 512, height: 512, channels: 3 } }).jpeg({ quality: 90 }).toBuffer();
    check("text-only", pdf([text]), "passed");
    check("multipage", pdf(Array(6).fill(text)), "passed");
    check("malformed", Buffer.from("%PDF-1.4\nNot a PDF\n%%EOF\n"), "rejected");
    check("disallowed annotations", pdf([text], undefined, true), "rejected");
    const source = join(directory, "plain.pdf");
    const encrypted = join(directory, "encrypted.pdf");
    writeFileSync(source, pdf([text]));
    execFileSync(qpdf!, ["--encrypt", "fixture-user", "fixture-owner", "256", "--", source, encrypted]);
    check("encrypted", readFileSync(encrypted), "rejected");
    for (const size of [10 * MiB, 12 * MiB, PDF_LIMITS.bytes - 1, PDF_LIMITS.bytes, PDF_LIMITS.bytes + 1]) {
      const pages = Math.floor(size / (jpeg.length + 1200));
      const data = pdf(Array(pages).fill(fullPage), jpeg, false, size);
      expect(data.length).toBe(size);
      check(`image-heavy (${pages} pages)`, data, size <= PDF_LIMITS.bytes ? "passed" : "rejected");
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);
