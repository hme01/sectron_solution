import { describe, expect, it } from "vitest";
import { cleanPgm, parsePgm, removeLines } from "@/lib/pdf/ruling";

/** Weiße Fläche 600 × 300 bei 300 dpi mit schwarzen Rechtecken (x, y, Breite, Höhe) */
const W = 600, H = 300;
function page(...boxes: [number, number, number, number][]): Uint8Array {
  const px = new Uint8Array(W * H).fill(255);
  for (const [x, y, w, h] of boxes) for (let j = y; j < y + h; j++) px.fill(0, j * W + x, j * W + x + w);
  return px;
}
const dark = (px: Uint8Array) => px.reduce((n, v) => n + (v < 176 ? 1 : 0), 0);

describe("Rahmenlinien vor der Texterkennung entfernen", () => {
  it("entfernt Feldrahmen, lässt Buchstabenstriche, Balken und Ankreuzkästchen stehen", () => {
    const frame = page([50, 50, 400, 3], [50, 125, 400, 3], [50, 50, 3, 78], [447, 50, 3, 78]);
    removeLines(frame, W, H, 300);
    // nur die vier Eckpunkte (Kreuzungen) dürfen bleiben
    expect(dark(frame)).toBeLessThanOrEqual(4 * 9);
    // Buchstabe „l“ einer Überschrift, Kästchen 3,5 mm, breiter Balken
    const keep = page([100, 60, 6, 60], [200, 60, 42, 3], [200, 99, 42, 3], [200, 60, 3, 42], [239, 60, 3, 42], [300, 40, 40, 200]), before = dark(keep);
    removeLines(keep, W, H, 300);
    expect(dark(keep)).toBe(before);
  });
  it("kommt mit leicht schrägen Linien zurecht und erhält Schrift, die eine Linie kreuzt", () => {
    const px = page([300, 80, 5, 50]);
    for (let x = 20; x < 580; x++) for (let t = 0; t < 3; t++) px[(100 + Math.floor(x / 80) + t) * W + x] = 0;
    removeLines(px, W, H, 300);
    expect(dark(px)).toBeGreaterThanOrEqual(5 * 50);
    expect(dark(px)).toBeLessThan(5 * 50 + 60);
  });
  it("verarbeitet nur gültige PGM-Dateien", () => {
    const px = page([50, 50, 3, 100]), file = Buffer.concat([Buffer.from(`P5\n# Kommentar\n${W} ${H}\n255\n`), px]);
    expect(parsePgm(file)).toMatchObject({ width: W, height: H });
    expect(dark(cleanPgm(file, 300).subarray(parsePgm(file)!.offset))).toBe(0);
    expect(parsePgm(file.subarray(0, 5000))).toBeNull();
    expect(cleanPgm(Buffer.from("kein Bild"), 300).toString()).toBe("kein Bild");
  });
});
