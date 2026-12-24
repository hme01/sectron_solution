"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { UploadResult } from "@/server/services/imports";

const ACCEPT = ".csv,.txt,.xlsx,.xlsm,.json,.pdf,.png,.jpg,.jpeg,.webp,.zip,.lohnpaket";
const MAX_BYTES = 25 * 1024 * 1024;
type Answer = "open" | "again" | "skip";
interface Question { file: string; text: string; answer: (a: Answer) => void }

/**
 * Dateien einlesen (Auswahl oder Ziehen und Ablegen). Übernommen wird hier noch nichts: Danach
 * öffnet sich die Prüfung bzw. die Ablage. `employeeId`: Das Dokument gehört zu dieser Personalakte.
 */
export function UploadArea({ employeeId, title = "Dateien hierher ziehen oder auswählen", text, compact = false }: { employeeId?: string; title?: string; text: string; compact?: boolean }) {
  const router = useRouter(), input = React.useRef<HTMLInputElement>(null);
  const [status, setStatus] = React.useState(""), [over, setOver] = React.useState(false), [question, setQuestion] = React.useState<Question | null>(null);

  async function send(file: File, force: boolean): Promise<UploadResult> {
    const body = new FormData();
    body.set("file", file);
    if (employeeId) body.set("employeeId", employeeId);
    if (force) body.set("force", "1");
    const res = await fetch("/api/datenimport", { method: "POST", body, credentials: "same-origin" });
    const data = (await res.json().catch(() => null)) as (UploadResult & { error?: string }) | null;
    if (!res.ok || !data) throw new Error(data?.error ?? (res.status === 413 ? "Die Datei ist zu groß." : "Die Datei konnte nicht eingelesen werden."));
    return data;
  }
  const ask = (file: string, content: string) => new Promise<Answer>((resolve) => setQuestion({ file, text: content, answer: (a) => { setQuestion(null); resolve(a); } }));

  async function upload(files: File[]) {
    if (status || !files.length) return;
    const runs: UploadResult["runs"] = [], docs: NonNullable<UploadResult["document"]>[] = [], failed: string[] = [];
    try {
      for (const [i, file] of files.entries()) {
        const label = files.length > 1 ? `${file.name} (${i + 1} von ${files.length})` : file.name;
        try {
          if (file.size > MAX_BYTES) throw new Error("Die Datei ist größer als 25 MB.");
          setStatus(`${label} wird eingelesen …`);
          let r = await send(file, false);
          if (r.duplicate) {
            const answer = await ask(file.name, r.duplicate.text);
            if (answer === "skip") continue;
            if (answer === "open") { router.push(r.duplicate.runId ? `/datenimport/${r.duplicate.runId}` : `/dokumente?q=${encodeURIComponent(file.name)}&ansicht=alle`); return; }
            r = await send(file, true);
          }
          if (r.isPackage) { toast.info("Das ist ein Sicherungspaket. Sie können es unter „Datensicherung“ ansehen und wiederherstellen."); router.push("/admin/backups#wiederherstellen"); return; }
          runs.push(...r.runs);
          if (r.document) docs.push(r.document);
          if (r.error) failed.push(`${file.name}: ${r.error}`);
        } catch (e) {
          failed.push(`${file.name}: ${e instanceof TypeError ? "Der Server ist gerade nicht erreichbar." : (e as Error).message}`);
        }
      }
    } finally {
      setStatus("");
      if (input.current) input.current.value = "";
    }
    const good = runs.filter((r) => !r.failed), open = docs.filter((d) => !d.filed).length, filed = docs.length - open;
    if (failed.length) toast.error(failed.join(" "), { duration: 15_000 });
    if (!good.length) {
      const parts = [filed ? `${filed === 1 ? "Dokument" : `${filed} Dokumente`} abgelegt.` : "", open ? `${open === 1 ? "Ein Dokument ist" : `${open} Dokumente sind`} noch nicht zugeordnet.` : ""].filter(Boolean);
      if (parts.length) toast.success(parts.join(" "));
    }
    if (good.length === 1) router.push(`/datenimport/${good[0]!.id}`);
    else if (runs.length > 1) router.push("/datenimport");
    else if (open && !employeeId) router.push("/dokumente");
    router.refresh();
  }

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); void upload([...e.dataTransfer.files]); }}
      className={cn("flex flex-col items-center gap-3 rounded-xl border-2 border-dashed bg-card px-4 text-center transition-colors", compact ? "py-5" : "py-8", over && "border-brand-orange bg-brand-orange/5")}
    >
      <div>
        <p className="font-medium">{title}</p>
        <p className="mx-auto mt-1 max-w-2xl text-sm text-muted-foreground">{text}</p>
      </div>
      <input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Dateien auswählen" onChange={(e) => void upload([...(e.target.files ?? [])])} />
      <Button type="button" onClick={() => input.current?.click()} disabled={!!status}>{status ? <Loader2 className="animate-spin" /> : <FileUp />} Dateien auswählen</Button>
      <p role="status" aria-live="polite" className={cn("text-sm text-muted-foreground", !status && "sr-only")}>{status}</p>
      {question && (
        <Dialog open onOpenChange={(o) => { if (!o) question.answer("skip"); }}>
          <DialogContent>
            <DialogHeader><DialogTitle className="pr-6">Diese Datei ist bereits vorhanden</DialogTitle><DialogDescription className="break-words">„{question.file}“ wurde {question.text}.</DialogDescription></DialogHeader>
            <DialogFooter className="flex-wrap">
              <Button variant="outline" onClick={() => question.answer("skip")}>Überspringen</Button>
              <Button variant="outline" onClick={() => question.answer("again")}>Trotzdem neu einlesen</Button>
              <Button onClick={() => question.answer("open")}>Vorhandenes öffnen</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
