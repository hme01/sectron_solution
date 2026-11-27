import { readDocument } from "@/server/services/documents";

/** Lädt das (verschlüsselt gespeicherte) Firmenlogo für die PDF-Erzeugung. */
export async function readDocumentForPdf(id: string): Promise<Buffer | null> {
  try {
    const doc = await readDocument(id);
    return doc && (doc.mimeType === "image/png" || doc.mimeType === "image/jpeg") ? doc.data : null;
  } catch {
    return null;
  }
}
