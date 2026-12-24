import { redirect } from "next/navigation";

/** Das Urlaubskonto steht in der Personalakte (alte Adresse bleibt gültig). */
export default async function VacationRedirect({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/mitarbeiter/${encodeURIComponent((await params).id)}?tab=urlaub`);
}
