/**
 * Rahmen- und Schreiblinien aus einer eingescannten Seite entfernen, bevor die Texterkennung liest.
 * Sonst werden Feldrahmen als Zeichen gelesen („| Frau“, „1069 123456“). Rein rechnerisch, ohne I/O.
 */
const DARK = 176; // auch hellgraue Rahmen

/** Graustufenbild im Format PGM (P5), wie es pdftoppm ohne „-png“ schreibt */
export function parsePgm(file: Buffer): { width: number; height: number; offset: number } | null {
  const m = /^P5\s+(?:#[^\n]*\n\s*)*(\d+)\s+(\d+)\s+255\s/.exec(file.subarray(0, 200).toString("latin1"));
  if (!m) return null;
  const width = Number(m[1]), height = Number(m[2]), offset = m[0].length;
  return width > 0 && height > 0 && file.length >= offset + width * height ? { width, height, offset } : null;
}

/**
 * Löscht lange, dünne Striche. Senkrecht zählt ab 5,5 mm (höher als Fließtext und Überschriften bis 20 pt),
 * waagerecht ab 10 mm. Kreuzt Schrift eine Linie, bleibt sie an dieser Stelle stehen. Ankreuzkästchen sind kleiner und bleiben.
 */
export function removeLines(px: Uint8Array, width: number, height: number, dpi: number): void {
  const mm = dpi / 25.4, thick = Math.max(3, Math.round(0.7 * mm));
  const sweep = (length: number, breadth: number, step: number, across: number, min: number) => {
    // Erst sammeln, dann löschen: Kreuzungen der beiden Richtungen sollen sich nicht gegenseitig zerstören
    const hits: number[] = [];
    for (let b = 1; b < breadth - 1; b++) {
      let run = 0;
      for (let l = 0; l <= length; l++) {
        const at = b * across + l * step;
        // Leicht schräge Vorlagen: der Strich darf um einen Bildpunkt springen
        if (l < length && (px[at]! < DARK || px[at - across]! < DARK || px[at + across]! < DARK)) { run++; continue; }
        if (run >= min) for (let k = l - run; k < l; k++) hits.push(b * across + k * step);
        run = 0;
      }
    }
    return hits;
  };
  const erase = (hits: number[], across: number, breadth: number, pos: (i: number) => number) => {
    const white: number[] = [];
    for (const i of hits) {
      if (px[i]! > 235) continue;
      const b = pos(i);
      let lo = 0, hi = 0;
      while (lo <= thick && b - lo - 1 >= 0 && px[i - (lo + 1) * across]! < DARK) lo++;
      while (hi <= thick && b + hi + 1 < breadth && px[i + (hi + 1) * across]! < DARK) hi++;
      if (lo + hi + 1 <= thick) white.push(i);
    }
    return white;
  };
  const vertical = sweep(height, width, width, 1, Math.round(5.5 * mm)), horizontal = sweep(width, height, 1, width, Math.round(10 * mm));
  const white = [erase(vertical, 1, width, (i) => i % width), erase(horizontal, width, height, (i) => Math.floor(i / width))];
  for (const list of white) for (const i of list) px[i] = 255;
}

/** Wie `removeLines` für eine PGM-Datei; Unbekanntes bleibt unverändert */
export function cleanPgm(file: Buffer, dpi: number): Buffer {
  const info = parsePgm(file);
  if (info) removeLines(file.subarray(info.offset, info.offset + info.width * info.height), info.width, info.height, dpi);
  return file;
}
