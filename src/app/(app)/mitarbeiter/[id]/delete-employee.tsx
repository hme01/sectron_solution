import Link from "next/link";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DeleteDialog } from "@/components/delete-dialog";
import type { EmployeeDeletionPreview } from "@/server/services/deletion";
import { deleteEmployeeAction } from "../actions";

export function DeleteEmployee({ id, preview }: { id: string; preview: EmployeeDeletionPreview }) {
  return (
    <DeleteDialog
      trigger={<Button variant="ghost" size="sm" className="text-destructive"><Trash2 /> Löschen</Button>}
      title="Mitarbeiter vollständig löschen?"
      description={`Folgende Daten von ${preview.label} werden gelöscht:`}
      action={deleteEmployeeAction.bind(null, id)}
      redirectTo="/mitarbeiter"
      blocked={preview.bound ? (
        <>
          <p className="font-medium">Löschen nicht möglich: Aufbewahrungspflicht</p>
          <p className="mt-1">
            Es gibt {preview.finalized} abgeschlossene Abrechnung(en). Sie dürfen erst ab {preview.deletableFrom} normal gelöscht werden.
            Sie können die Personalakte stattdessen <b>archivieren</b> – oder unter{" "}
            <Link href="/admin/einstellungen?tab=retention" className="text-primary underline underline-offset-4">Einstellungen → Datenlöschung &amp; Aufbewahrung</Link>{" "}
            zuerst das Aufbewahrungsarchiv exportieren und dann bereinigen.
          </p>
        </>
      ) : undefined}
    >
      <ul className="list-disc pl-5">
        <li>Persönliche Daten, Anschrift und Kontaktdaten</li>
        <li>Steuerdaten, Sozialversicherungsdaten und Bankverbindung</li>
        <li>{preview.employments} Beschäftigungs-/Vergütungsstände, {preview.vacationEntries} Urlaubs- und Fehlzeiteneinträge, Jahreswerte</li>
        <li>{preview.drafts} offene Abrechnung(en){preview.finalized ? ` und ${preview.finalized} abgeschlossene Abrechnung(en)` : ""}</li>
        <li>{preview.documents} gespeicherte Dokument(e) und {preview.importFiles} importierte Datei(en)</li>
        <li>Name und Inhalte in Importhistorie und Protokoll (die Einträge bleiben ohne Personenbezug)</li>
      </ul>
    </DeleteDialog>
  );
}
