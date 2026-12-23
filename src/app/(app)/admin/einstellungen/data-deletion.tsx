"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import type { ResetPreview } from "@/server/services/deletion";
import { fullResetAction, purgeArchivedAction, type ResetSummary } from "./retention-actions";

const PURGE_PHRASE = "AUFBEWAHRUNGSDATEN LÖSCHEN";
const RESET_PHRASE = "ALLE DATEN LÖSCHEN";

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--primary)] md:size-4" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function Text({ id, label, value, onChange, type = "text", autoComplete = "off" }: { id: string; label: React.ReactNode; value: string; onChange: (v: string) => void; type?: string; autoComplete?: string }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function ArchiveForm({ minLength, available }: { minLength: number; available: number }) {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [repeat, setRepeat] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const valid = password.length >= minLength && password === repeat;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setPending(true);
    try {
      const res = await fetch("/api/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      if (!res.ok) {
        toast.error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Das Archiv konnte nicht erstellt werden.");
        return;
      }
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "Aufbewahrungsarchiv.zip";
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      toast.success("Archiv erstellt. Bitte prüfen, dass die Datei gespeichert wurde und sich öffnen lässt.");
      setPassword("");
      setRepeat("");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  if (!available) return <p className="text-sm text-muted-foreground">Es gibt noch keine abgeschlossenen Abrechnungen.</p>;
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <Text id="archive-pw" type="password" autoComplete="new-password" label={`Archiv-Passwort (mind. ${minLength} Zeichen)`} value={password} onChange={setPassword} />
      <Text id="archive-pw2" type="password" autoComplete="new-password" label="Passwort wiederholen" value={repeat} onChange={setRepeat} />
      <div className="sm:col-span-2">
        <Button type="submit" disabled={!valid || pending}>{pending ? <Loader2 className="animate-spin" /> : <Download />} Archiv herunterladen</Button>
      </div>
    </form>
  );
}

export function PurgeForm({ employees }: { employees: { id: string; label: string; payslips: number; deletableFrom: number; exit: string | null; archived: boolean }[] }) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [declaration, setDeclaration] = React.useState(false);
  const [phrase, setPhrase] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [pending, startTransition] = React.useTransition();
  const ready = selected.length > 0 && declaration && phrase === PURGE_PHRASE && password;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    const names = employees.filter((x) => selected.includes(x.id)).map((x) => x.label).join("\n");
    if (!window.confirm(`Endgültig löschen (Personalakten, Abrechnungen, Lohnkonten, Dokumente):\n\n${names}`)) return;
    startTransition(async () => {
      const res = await purgeArchivedAction({ employeeIds: selected, password, phrase, declaration });
      setPassword("");
      if (res.ok) {
        toast.success(res.message ?? "Bereinigt.");
        setSelected([]);
        setPhrase("");
        setDeclaration(false);
        router.refresh();
      } else toast.error(res.error);
    });
  }

  if (!employees.length) return <p className="text-sm text-muted-foreground">Keine aufbewahrungspflichtigen Unterlagen vorhanden.</p>;
  return (
    <form onSubmit={submit} className="grid gap-4">
      <ul className="grid gap-2">
        {employees.map((x) => (
          <li key={x.id}>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[var(--primary)] md:size-4" disabled={!x.archived} checked={selected.includes(x.id)}
                onChange={(e) => setSelected((s) => (e.target.checked ? [...s, x.id] : s.filter((i) => i !== x.id)))} />
              <span>
                <b>{x.label}</b> · {x.payslips} Abrechnung(en){x.exit ? ` · Austritt ${x.exit}` : ""} · normal löschbar ab {x.deletableFrom}
                <span className="block text-xs text-muted-foreground">{x.archived ? "Im aktuellen Archiv enthalten" : "Noch nicht (aktuell) archiviert – zuerst Schritt 1 ausführen"}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Check checked={declaration} onChange={setDeclaration}>
        Ich habe das Archiv gespeichert, geöffnet und geprüft. Mir ist bekannt, dass die gesetzliche Aufbewahrungspflicht weiter besteht und
        ich sie mit diesem Archiv erfüllen muss.
      </Check>
      <div className="grid gap-3 sm:grid-cols-2">
        <Text id="purge-phrase" label={<>Zur Bestätigung „{PURGE_PHRASE}“ eingeben</>} value={phrase} onChange={setPhrase} />
        <Text id="purge-pw" type="password" autoComplete="current-password" label="Ihr Anmelde-Passwort" value={password} onChange={setPassword} />
      </div>
      <div><Button type="submit" variant="destructive" disabled={!ready || pending}>{pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Ausgewählte endgültig löschen</Button></div>
    </form>
  );
}

export function ResetDialog({ preview }: { preview: ResetPreview }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [phrase, setPhrase] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [includeBound, setIncludeBound] = React.useState(false);
  const [declaration, setDeclaration] = React.useState(false);
  const [deleteUsers, setDeleteUsers] = React.useState(false);
  const [deleteBackups, setDeleteBackups] = React.useState(false);
  const [backup, setBackup] = React.useState(true);
  const [result, setResult] = React.useState<ResetSummary | null>(null);
  const [pending, startTransition] = React.useTransition();
  const keeps = preview.boundEmployees > 0 && !includeBound;
  const boundReady = !includeBound || preview.boundEmployees === 0 || (declaration && preview.boundArchived);
  const ready = phrase === RESET_PHRASE && !!password && boundReady;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    startTransition(async () => {
      const res = await fullResetAction({ phrase, password, includeRetentionBound: includeBound, declaration, deleteUsers, deleteBackups, createBackup: backup && !deleteBackups });
      setPassword("");
      if (res.ok) {
        setResult(res.data ?? null);
        setPhrase("");
        setOpen(false);
        toast.success(res.message ?? "Zurückgesetzt.");
        router.refresh();
      } else toast.error(res.error);
    });
  }

  return (
    <div className="grid gap-3">
      {result && (
        <Alert variant="success">
          <AlertDescription className="text-foreground">
            Gelöscht: {result.mitarbeiter} Mitarbeiter, {result.abrechnungen} Abrechnungen, {result.dokumente} Dokumente, {result.krankenkassen} Krankenkassen,{" "}
            {result.benutzer} Benutzer, {result.backups} Backup-Dateien.{result.aufbewahrt ? ` ${result.aufbewahrt} Mitarbeiter mit Aufbewahrungspflicht wurden archiviert behalten.` : ""}
          </AlertDescription>
        </Alert>
      )}
      <Dialog open={open} onOpenChange={(v) => { setOpen(v); setPhrase(""); setPassword(""); }}>
        <DialogTrigger asChild><Button variant="destructive" className="justify-self-start"><AlertTriangle /> Alle Daten löschen …</Button></DialogTrigger>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Alle Daten löschen?</DialogTitle>
            <DialogDescription>Dieser Schritt lässt sich nicht rückgängig machen. Gelöscht werden:</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4">
            <ul className="list-disc pl-5 text-sm">
              <li>{keeps ? preview.employees - preview.boundEmployees : preview.employees} Mitarbeiter mit Stamm-, Steuer-, Sozialversicherungs- und Bankdaten ({preview.vacationEntries} Urlaubseinträge)</li>
              <li>{keeps ? preview.payslips - preview.boundPayslips : preview.payslips} Abrechnungen</li>
              <li>{preview.insurers} Krankenkassen mit Beitragssätzen{keeps ? " (außer noch benötigte)" : ""}</li>
              <li>{preview.importRuns} Importe mit Dateien und Historie, {preview.documents} Dokumente (auch Logo){keeps ? " außer aufbewahrten" : ""}</li>
              <li>Firmendaten, {preview.wageTypes} eigene Lohnarten, eigene Jahresparameter, {preview.auditEntries} Protokolleinträge</li>
            </ul>
            {preview.boundEmployees > 0 && (
              <div className="grid gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <p><b>{preview.boundEmployees} Mitarbeiter mit {preview.boundPayslips} abgeschlossenen Abrechnungen sind aufbewahrungspflichtig.</b> Sie bleiben erhalten (archiviert), außer Sie wählen:</p>
                <Check checked={includeBound} onChange={setIncludeBound}>Auch aufbewahrungspflichtige Unterlagen löschen</Check>
                {includeBound && (preview.boundArchived
                  ? <Check checked={declaration} onChange={setDeclaration}>Ich habe das Aufbewahrungsarchiv gespeichert und geprüft und erfülle die Aufbewahrungspflicht damit.</Check>
                  : <p className="text-destructive">Dafür fehlt ein aktuelles Aufbewahrungsarchiv – bitte zuerst oben Schritt 1 ausführen.</p>)}
              </div>
            )}
            <div className="grid gap-2">
              {preview.otherUsers > 0 && <Check checked={deleteUsers} onChange={setDeleteUsers}>Auch die anderen {preview.otherUsers} Benutzerkonten löschen</Check>}
              <Check checked={deleteBackups} onChange={setDeleteBackups}>Auch alle {preview.backups} Backup-Dateien löschen (sonst enthalten sie die Daten weiterhin)</Check>
              {!deleteBackups && <Check checked={backup} onChange={setBackup}>Vorher noch ein verschlüsseltes Backup erstellen (empfohlen)</Check>}
            </div>
            <Text id="reset-phrase" label={<>Zur Bestätigung <b>{RESET_PHRASE}</b> eingeben</>} value={phrase} onChange={setPhrase} />
            <Text id="reset-pw" type="password" autoComplete="current-password" label="Ihr Anmelde-Passwort" value={password} onChange={setPassword} />
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">Abbrechen</Button></DialogClose>
              <Button type="submit" variant="destructive" disabled={!ready || pending}>{pending ? <Loader2 className="animate-spin" /> : <Trash2 />} Endgültig zurücksetzen</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
