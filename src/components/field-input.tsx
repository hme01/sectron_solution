"use client";

import * as React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import type { FieldDef } from "@/lib/records/fields";

/** Eingabefeld zu einer Angabe der Personalakte (`src/lib/records/fields.ts`) */
export function FieldInput({ field: f, value, onChange, insurers, label, error, className, placeholderOption, autoFocus, idPrefix = "f" }: {
  field: FieldDef;
  value: string;
  onChange: (value: string) => void;
  insurers: { id: string; name: string }[];
  label?: string;
  error?: string;
  className?: string;
  /** Leere Auswahl voranstellen (Sammelbearbeitung) */
  placeholderOption?: string;
  autoFocus?: boolean;
  idPrefix?: string;
}) {
  const id = `${idPrefix}-${f.path}`, text = label ?? f.label, invalid = !!error || undefined;
  if (f.kind === "check") {
    return (
      <label className={cn("flex items-center gap-2.5 text-sm pointer-coarse:min-h-11", className)}>
        <input type="checkbox" id={id} name={f.path} checked={value === "true"} onChange={(e) => onChange(String(e.target.checked))} className="size-4 shrink-0 accent-[var(--primary)] pointer-coarse:size-6" /> {text}
      </label>
    );
  }
  const options = f.path === "sv.insurerId" ? [["", "– keine gesetzliche Kasse / privat –"], ...insurers.map((i) => [i.id, i.name])] : f.options ?? [];
  const list = placeholderOption ? [["", placeholderOption], ...options.filter(([k]) => k !== "")] : options;
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>{text}{f.kind === "eur" ? " (€)" : ""}</Label>
      {f.kind === "select" ? (
        <NativeSelect id={id} name={f.path} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} autoFocus={autoFocus}>
          {list.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
        </NativeSelect>
      ) : (
        <Input
          id={id} name={f.path} type={f.kind === "date" ? "date" : "text"} inputMode={f.kind === "eur" || f.kind === "num" ? "decimal" : f.kind === "int" ? "numeric" : undefined}
          value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} autoComplete="off" autoFocus={autoFocus}
        />
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : f.hint ? <p className="text-xs text-muted-foreground">{f.hint}</p> : null}
    </div>
  );
}
