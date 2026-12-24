"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArchiveRestore, Download, FileUp, Loader2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadPost, request, useBusy } from "@/components/download";
import { formatDateTime } from "@/lib/utils";
import type { PackagePreview } from "@/server/services/package";

/** Sicherungspaket herunterladen; das Passwort ist freiwillig */
export function CreatePackage({ minLength }: { minLength: number }) {
  const [password, setPassword] = React.useState(""), [busy, run] = useBusy(), short = password.length > 0 && password.length < minLength;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Sicherungspaket herunterladen</CardTitle>
        <CardDescription>Eine Datei mit allen Mitarbeitern, Abrechnungen, Dokumenten und Importen, zum Aufbewahren oder für den Umzug auf einen anderen Rechner.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (await downloadPost("/api/sicherung", { password }, "Sicherungspaket.zip")) { toast.success("Sicherungspaket erstellt."); setPassword(""); } }); }}>
          <div className="grid gap-1.5">
            <Label htmlFor="package-password">Passwort (empfohlen)</Label>
            <Input id="package-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={short || undefined} />
            <p className={short ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{short ? `Mindestens ${minLength} Zeichen.` : "Mit Passwort ist die Datei verschlüsselt. Ohne Passwort sind die Lohndaten für jeden lesbar, der die Datei hat."}</p>
          </div>
          <div><Button type="submit" disabled={busy || short}>{busy ? <Loader2 className="animate-spin" /> : <Download />} Sicherungspaket erstellen</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

const names = (list: string[]) => `${list.slice(0, 12).join("; ")}${list.length > 12 ? ` und ${list.length - 12} weitere` : ""}`;

/** Sicherungspaket ansehen und Fehlendes ergänzen. Vor der Bestätigung wird nichts geändert. */
export function RestorePackage() {
  const router = useRouter(), input = React.useRef<HTMLInputElement>(null), [busy, run] = useBusy();
  const [file, setFile] = React.useState<File | null>(null), [password, setPassword] = React.useState(""), [locked, setLocked] = React.useState(false), [preview, setPreview] = React.useState<PackagePreview | null>(null), [done, setDone] = React.useState<{ added: Record<string, number>; notes: string[] } | null>(null);
  const send = (path: string, f: File) => { const body = new FormData(); body.set("file", f); body.set("password", password); return request(path, { method: "POST", body }); };
  const reset = () => { setFile(null); setPassword(""); setLocked(false); setPreview(null); if (input.current) input.current.value = ""; };
  const open = (f: File) => run(async () => { const res = await send("/api/sicherung/vorschau", f); if (res) setPreview((await res.json()) as PackagePreview); });
  async function choose(f: File | undefined) {
    if (!f) return;
    setDone(null); setPreview(null); setFile(f); setPassword("");
    const sealed = (await f.slice(0, 10).text()) === "LOHNPAKET1";
    setLocked(sealed);
    if (!sealed) await open(f);
  }
  const adds = Object.entries(preview?.added ?? {}).filter(([, n]) => n > 0);
  return (
    <Card id="wiederherstellen" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>Aus einem Sicherungspaket wiederherstellen</CardTitle>
        <CardDescription>Sie sehen zuerst, was das Paket enthält. Ergänzt wird nur, was heute fehlt. Vorhandene Daten und abgeschlossene Abrechnungen bleiben unverändert.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={input} type="file" accept=".zip,.lohnpaket,.json" className="sr-only" tabIndex={-1} aria-label="Sicherungspaket auswählen" onChange={(e) => void choose(e.target.files?.[0])} />
          <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy && !preview ? <Loader2 className="animate-spin" /> : <FileUp />} Sicherungspaket auswählen</Button>
          {file && <span className="min-w-0 break-all text-sm text-muted-foreground">{file.name}</span>}
        </div>
        {file && locked && !preview && (
          <form className="grid gap-3 sm:max-w-sm" onSubmit={(e) => { e.preventDefault(); void open(file); }}>
            <div className="grid gap-1.5"><Label htmlFor="restore-password">Passwort des Pakets</Label><Input id="restore-password" type="password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            <div><Button type="submit" disabled={busy || !password}>{busy && <Loader2 className="animate-spin" />} Öffnen</Button></div>
          </form>
        )}
        {file && preview && (
          <div className="grid gap-4">
            <p className="text-sm">{preview.savedAt ? `Stand ${formatDateTime(preview.savedAt)}, ` : ""}{preview.files} {preview.files === 1 ? "Datei" : "Dateien"} enthalten.</p>
            <div className="overflow-hidden rounded-md border">
              <Table>
                <TableHeader><TableRow><TableHead><span className="sr-only">Art</span></TableHead><TableHead className="text-right">Im Paket</TableHead><TableHead className="text-right">Aktuell</TableHead><TableHead className="text-right">Wird ergänzt</TableHead></TableRow></TableHeader>
                <TableBody>{preview.counts.map((c) => <TableRow key={c.label}><TableCell>{c.label}</TableCell><TableCell className="text-right tabular">{c.backup}</TableCell><TableCell className="text-right tabular">{c.current}</TableCell><TableCell className="text-right font-medium tabular">{preview.added[c.label] || "–"}</TableCell></TableRow>)}</TableBody>
              </Table>
            </div>
            {preview.onlyBackup.length > 0 && <p className="text-sm">Nur im Paket: {names(preview.onlyBackup)}</p>}
            {preview.onlyCurrent.length > 0 && <p className="text-sm">Nur im aktuellen Bestand: {names(preview.onlyCurrent)}</p>}
            {preview.onlyData && <p className="text-sm text-muted-foreground">Diese Datei enthält nur Daten, keine Originaldokumente.</p>}
            {preview.notes.length > 0 && <Alert variant="info"><AlertDescription className="text-foreground">{preview.notes.map((n) => <p key={n}>{n}</p>)}</AlertDescription></Alert>}
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy || !adds.length} onClick={() => void run(async () => { const res = await send("/api/sicherung/wiederherstellen", file); if (!res) return; setDone((await res.json()) as typeof done); reset(); toast.success("Fehlende Daten ergänzt."); router.refresh(); })}>{busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} {adds.length ? "Fehlendes ergänzen" : "Es fehlt nichts"}</Button>
              <Button variant="outline" disabled={busy} onClick={reset}>Abbrechen</Button>
            </div>
          </div>
        )}
        {done && (
          <Alert variant="success"><AlertDescription className="text-foreground">
            <p>Ergänzt: {Object.entries(done.added).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k}`).join(", ") || "nichts"}.</p>
            {done.notes.map((n) => <p key={n}>{n}</p>)}
          </AlertDescription></Alert>
        )}
      </CardContent>
    </Card>
  );
}
