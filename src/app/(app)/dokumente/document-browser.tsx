"use client";

import * as React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { EmptyState } from "@/components/page-header";
import { Segments } from "@/components/selection";
import { DOCUMENT_KINDS } from "@/lib/records/model";
import type { DocumentItem } from "@/server/services/documents";
import { DocumentTable } from "./document-table";

type Option = { id: string; name: string };

export function DocumentBrowser({ documents, people, insurers, editable, imports, initial }: { documents: DocumentItem[]; people: Option[]; insurers: Option[]; editable: boolean; imports: boolean; initial: { q: string; all: boolean } }) {
  const open = documents.filter((d) => !d.employeeId && !d.insurerId);
  const [view, setView] = React.useState<"offen" | "alle">(initial.all || !open.length ? "alle" : "offen"), [kind, setKind] = React.useState(""), [q, setQ] = React.useState(initial.q);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = (view === "offen" ? open : documents).filter((d) => (!kind || d.kind === kind) && words.every((w) => `${d.name} ${d.owner}`.toLowerCase().includes(w))).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  return (
    <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <Segments label="Ansicht" value={view} onChange={setView} options={[["offen", `Noch nicht zugeordnet (${open.length})`], ["alle", `Alle (${documents.length})`]]} />
        <div className="sm:ml-auto sm:w-56"><NativeSelect value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Art"><option value="">Alle Arten</option>{Object.entries(DOCUMENT_KINDS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</NativeSelect></div>
        <div className="relative sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Dateiname, Mitarbeiter …" className="pl-9" aria-label="Dokumente suchen" />
        </div>
      </div>
      {list.length ? <DocumentTable documents={list} people={people} insurers={insurers} editable={editable} imports={imports} /> : <EmptyState title={view === "offen" && !q && !kind ? "Alle Dokumente sind zugeordnet" : documents.length ? "Keine Dokumente gefunden" : "Noch keine Dokumente"} />}
    </>
  );
}
