import * as React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ActionForm, SubmitButton } from "@/components/forms";
import type { ImportKind } from "@/lib/import/draft";
import { uploadImportAction } from "./actions";

export function UploadCard({ id, title, description, icon, kind, format, accept, children }: {
  id: string;
  title: string;
  description: string;
  icon: React.ReactNode;
  kind: ImportKind | null;
  format: "CSV" | "PDF" | null;
  accept: string;
  children?: React.ReactNode;
}) {
  return (
    <Card id={id} className="flex flex-col">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 [&>svg]:size-5 [&>svg]:text-primary">{icon}{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto grid gap-3">
        <ActionForm action={uploadImportAction.bind(null, kind, format)} redirectToPrefix="/datenimport/" className="grid gap-3">
          <Input type="file" name="file" accept={accept} required aria-label={`${title}: Datei wählen`} className="h-auto py-2 file:mr-3 file:cursor-pointer" />
          <div><SubmitButton>Datei einlesen</SubmitButton></div>
        </ActionForm>
        {children && <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">{children}</div>}
      </CardContent>
    </Card>
  );
}
