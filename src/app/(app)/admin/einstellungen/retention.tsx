import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ActionButton } from "@/components/forms";
import { RETENTION_YEARS, retentionCandidates } from "@/server/services/retention";
import { formatDate } from "@/lib/utils";
import { purgeEmployeeAction } from "./retention-actions";

export async function RetentionCard() {
  const candidates = await retentionCandidates();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Aufbewahrung & Löschung</CardTitle>
        <CardDescription>
          Lohnunterlagen werden {RETENTION_YEARS} volle Kalenderjahre nach dem Jahr der letzten Abrechnung bzw. des Austritts aufbewahrt
          (§ 147 AO, § 41 EStG, § 28f SGB IV). Danach können Personalakten hier endgültig gelöscht werden. Benutzerkonten mit
          aufbewahrungspflichtigen Vorgängen werden gesperrt statt gelöscht.
        </CardDescription>
      </CardHeader>
      {candidates.length === 0 ? (
        <CardContent><p className="text-sm text-muted-foreground">Derzeit sind keine Personalakten zur Löschung fällig.</p></CardContent>
      ) : (
        <Table>
          <TableHeader><TableRow><TableHead>Pers.-Nr.</TableHead><TableHead>Name</TableHead><TableHead>Austritt</TableHead><TableHead>Letztes Jahr</TableHead><TableHead /></TableRow></TableHeader>
          <TableBody>
            {candidates.map((c) => (
              <TableRow key={c.id}>
                <TableCell>{c.personnelNumber}</TableCell>
                <TableCell>{c.lastName}, {c.firstName}</TableCell>
                <TableCell>{formatDate(c.exitDate)}</TableCell>
                <TableCell>{c.lastYear}</TableCell>
                <TableCell className="text-right">
                  <ActionButton action={purgeEmployeeAction.bind(null, c.id)} variant="destructive" confirmMessage="Personalakte inkl. aller Abrechnungen endgültig löschen? Dies kann nicht rückgängig gemacht werden (Backups ausgenommen).">Endgültig löschen</ActionButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
