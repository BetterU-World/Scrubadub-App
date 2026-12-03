import sharp from "sharp";
import path from "node:path";
const root = path.resolve("docs/my-site-polish");
for (const theme of ["light", "dark"]) for (const width of [390, 1440]) {
  const panels = [];
  const panelWidth = width === 390 ? 280 : 480;
  const cropHeight = width === 390 ? 1600 : 1500;
  const panelHeight = Math.ceil(cropHeight * panelWidth / width) + 36;
  for (const [row, stage] of ["before", "after"].entries()) for (const [col, id] of ["C", "E", "G"].entries()) {
    const input = path.join(root, stage, `${id}-${width}-${theme}-0D7568.webp`);
    const metadata = await sharp(input).metadata();
    const buffer = await sharp(input).extract({ left: 0, top: 0, width, height: Math.min(metadata.height, cropHeight) })
      .resize(panelWidth, panelHeight - 36, { fit: "contain", position: "top", background: "#eee" }).toBuffer();
    const name = { C: "Signature", E: "Serenity", G: "Vibrant" }[id];
    const label = Buffer.from(`<svg width="${panelWidth}" height="36"><rect width="100%" height="100%" fill="#fff"/><text x="12" y="24" font-family="sans-serif" font-size="16" fill="#111">${stage}: ${name} · ${theme}</text></svg>`);
    panels.push({ input: label, left: col * panelWidth, top: row * panelHeight });
    panels.push({ input: buffer, left: col * panelWidth, top: row * panelHeight + 36 });
  }
  await sharp({ create: { width: panelWidth * 3, height: panelHeight * 2, channels: 3, background: "#eee" } }).composite(panels)
    .png().toFile(path.join(root, `comparison-${width}-${theme}.png`));
}
