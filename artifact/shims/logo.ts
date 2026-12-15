/** Ersatz für `src/lib/pdf/logo.ts` in der Artefakt-Version: Logos liegen als data:-URL in der lokalen Datei. */
let logos: Record<string, string> = {};

export function setLogos(next: Record<string, string>) {
  logos = next ?? {};
}

/** pdfkit akzeptiert data:-URLs direkt als Bildquelle. */
export async function readDocumentForPdf(id: string): Promise<string | null> {
  const url = logos[id];
  return url && /^data:image\/(png|jpeg);base64,/.test(url) ? url : null;
}
