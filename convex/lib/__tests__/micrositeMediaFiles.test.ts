import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { normalizeMedia } from "../../micrositeMediaFiles";

describe("microsite image normalization", () => {
  it.each([[300, 60], [60, 300], [128, 128]])("preserves transparent %i×%i logos without cropping", async (width, height) => {
    const input = await sharp({ create: { width, height, channels: 4, background: { r: 10, g: 105, b: 75, alpha: 0.5 } } }).png().toBuffer();
    const output = await normalizeMedia(input, "logo", "image/png");
    expect(output).toMatchObject({ width, height, mime: "image/webp" });
    const { data, info } = await sharp(output.data).raw().toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect([...data.subarray(0, 4)]).toEqual([10, 105, 75, 128]);
  });

  it("keeps hero proportions and enforces branding size and dimension limits", async () => {
    const input = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#336699" } }).jpeg().toBuffer();
    await expect(normalizeMedia(input, "hero", "image/jpeg")).resolves.toMatchObject({ width: 1600, height: 900 });
    await expect(normalizeMedia(input, "logo", "image/jpeg")).rejects.toThrow(/dimensions|pixel limit/);
    await expect(normalizeMedia(Buffer.alloc(600_001), "hero", "image/jpeg")).rejects.toThrow("size limit");
    await expect(normalizeMedia(Buffer.from("not an image"), "logo", "image/png")).rejects.toThrow("valid");
  });

  it("re-encodes a still photo and strips EXIF and other source metadata", async () => {
    const input = await sharp({ create: { width: 320, height: 240, channels: 3, background: "#6490b0" } })
      .jpeg().withExif({ IFD0: { Copyright: "private fixture" } }).toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const output = await normalizeMedia(input, "gallery", "image/jpeg");
    expect(output).toMatchObject({ width: 320, height: 240, mime: "image/jpeg" });
    const metadata = await sharp(output.data).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
  });

  it("rejects malformed bytes, misleading types, over-cap bytes or dimensions, and animated WebP containers", async () => {
    const png = await sharp({ create: { width: 641, height: 8, channels: 3, background: "#ffffff" } }).png().toBuffer();
    await expect(normalizeMedia(png, "portrait", "image/png")).rejects.toThrow("dimensions");
    await expect(normalizeMedia(png, "gallery", "image/jpeg")).rejects.toThrow();
    await expect(normalizeMedia(Buffer.concat([png, Buffer.from("<svg>")]), "gallery", "image/png")).rejects.toThrow();
    await expect(normalizeMedia(Buffer.alloc(600_001), "gallery", "image/jpeg")).rejects.toThrow("size limit");

    const animated = Buffer.alloc(26);
    animated.write("RIFF", 0);
    animated.writeUInt32LE(18, 4);
    animated.write("WEBPANIM", 8);
    animated.writeUInt32LE(6, 16);
    await expect(normalizeMedia(animated, "gallery", "image/webp")).rejects.toThrow("still");
  });
});
