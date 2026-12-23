/** Fügt die PDF-Datenblöcke zusammen – in Node als Buffer, im Browser (Artefakt-Version) als Uint8Array. */
export function concatChunks(chunks: Uint8Array[]): Buffer {
  if (typeof Buffer !== "undefined") return Buffer.concat(chunks);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out as unknown as Buffer;
}
