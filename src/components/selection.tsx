"use client";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Mehrfachauswahl für Listen. Ausgeblendete oder gelöschte Einträge fallen aus der Auswahl heraus. */
export function useSelection(ids: string[]) {
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const known = React.useMemo(() => new Set(ids), [ids]);
  const chosen = React.useMemo(() => [...picked].filter((id) => known.has(id)), [picked, known]);
  return {
    ids: chosen,
    has: (id: string) => picked.has(id) && known.has(id),
    toggle: (id: string, on: boolean) => setPicked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }),
    all: ids.length > 0 && chosen.length === ids.length,
    some: chosen.length > 0,
    toggleAll: (on: boolean) => setPicked(on ? new Set(ids) : new Set()),
    clear: () => setPicked(new Set()),
  };
}
export type Selection = ReturnType<typeof useSelection>;

const box = "size-4 shrink-0 cursor-pointer accent-[var(--primary)] pointer-coarse:size-6";
export function SelectAll({ sel, label = "Alle auswählen" }: { sel: Selection; label?: string }) {
  return <input type="checkbox" className={box} aria-label={label} checked={sel.all} ref={(el) => { if (el) el.indeterminate = sel.some && !sel.all; }} onChange={(e) => sel.toggleAll(e.target.checked)} />;
}
export function SelectOne({ sel, id, label }: { sel: Selection; id: string; label: string }) {
  return <input type="checkbox" className={box} aria-label={`${label} auswählen`} checked={sel.has(id)} onChange={(e) => sel.toggle(id, e.target.checked)} onClick={(e) => e.stopPropagation()} />;
}

/** Leiste mit den Aktionen für alle ausgewählten Einträge; erscheint erst bei einer Auswahl. */
export function BulkBar({ sel, children, className }: { sel: Selection; children: React.ReactNode; className?: string }) {
  if (!sel.some) return null;
  return (
    <div role="region" aria-label="Aktionen für die Auswahl" className={cn("sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand-orange/60 bg-card px-3 py-2 shadow-sm lg:top-2", className)}>
      <span className="mr-1 text-sm font-medium">{sel.ids.length} ausgewählt</span>
      {children}
      <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={sel.clear}><X /> Auswahl aufheben</Button>
    </div>
  );
}

/** Umschalter für Filter und Bereiche einer Liste */
export function Segments<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
      {options.map(([k, text]) => (
        <button
          key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}
          className={cn("min-h-8 cursor-pointer rounded-md px-3 text-sm font-medium transition-colors pointer-coarse:min-h-10", k === value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground")}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
