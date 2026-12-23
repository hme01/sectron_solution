"use client";

import * as React from "react";
import { DeleteDialog } from "@/components/delete-dialog";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { deleteInsurerAction } from "./actions";

export function DeleteInsurer({ id, preview, others, children }: {
  id: string;
  preview: { name: string; ratePeriods: number; insured: string[] };
  others: { id: string; name: string }[];
  children: React.ReactNode;
}) {
  const [target, setTarget] = React.useState("");
  return (
    <DeleteDialog
      trigger={children}
      title="Krankenkasse löschen?"
      description={`${preview.name} und folgende Daten werden gelöscht:`}
      action={() => deleteInsurerAction(id, target || null)}
    >
      <ul className="list-disc pl-5">
        <li>Stammdaten und Beitragssätze der Kasse</li>
        <li>{preview.ratePeriods} Beitragssatz-Zeitraum/-räume</li>
        <li>Importdateien, die ausschließlich diese Kasse betreffen</li>
      </ul>
      <p className="text-muted-foreground">Abgeschlossene Abrechnungen behalten den Kassennamen und die damals verwendeten Sätze (Aufbewahrungspflicht).</p>
      {preview.insured.length > 0 && (
        <div className="grid gap-2 rounded-md border p-3">
          <p className="font-medium">{preview.insured.length} Mitarbeiter sind hier versichert:</p>
          <p className="text-muted-foreground">{preview.insured.slice(0, 15).join(" · ")}{preview.insured.length > 15 ? ` · und ${preview.insured.length - 15} weitere` : ""}</p>
          <Label htmlFor={`target-${id}`}>Was soll mit ihnen geschehen?</Label>
          <NativeSelect id={`target-${id}`} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Ohne Krankenkasse weiterführen (bitte später zuordnen)</option>
            {others.map((o) => <option key={o.id} value={o.id}>Auf {o.name} umstellen</option>)}
          </NativeSelect>
        </div>
      )}
    </DeleteDialog>
  );
}
