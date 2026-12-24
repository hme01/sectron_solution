"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertCircle, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { cn } from "@/lib/utils";

export type ClientActionResult<T = unknown> =
  | { ok: true; message?: string; /** Hinweis, den der Anwender beachten sollte */ warning?: string; data?: T }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const OFFLINE = "Der Server ist gerade nicht erreichbar. Ihre Eingaben sind noch da – bitte in einem Moment erneut versuchen.";
/**
 * Führt eine Server Action aus und zeigt ihr Ergebnis als Meldung. Verbindungsfehler werden
 * verständlich gemeldet; Weiterleitungen von Next.js laufen durch.
 */
export async function runClientAction<T>(action: () => Promise<ClientActionResult<T>>): Promise<ClientActionResult<T>> {
  let res: ClientActionResult<T>;
  try {
    res = await action();
  } catch (e) {
    if (String((e as { digest?: unknown } | null)?.digest ?? "").startsWith("NEXT_")) throw e;
    res = { ok: false, error: OFFLINE };
  }
  if (!res.ok) toast.error(res.error);
  else {
    if (res.message) toast.success(res.message);
    if (res.warning) toast.warning(res.warning, { duration: 12_000 });
  }
  return res;
}

/** Server Action aus einer Schaltfläche oder einem Dialog heraus ausführen */
export function useAction() {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const run = React.useCallback(<T,>(action: () => Promise<ClientActionResult<T>>, o: { onOk?: (data: T | undefined) => void; onError?: (res: { error: string; fieldErrors?: Record<string, string> }) => void; redirectTo?: string | ((data: T | undefined) => string | undefined) } = {}) => {
    startTransition(async () => {
      const res = await runClientAction(action);
      if (!res.ok) { o.onError?.(res); return; }
      o.onOk?.(res.data);
      const target = typeof o.redirectTo === "function" ? o.redirectTo(res.data) : o.redirectTo;
      if (target) router.push(target);
      router.refresh();
    });
  }, [router]);
  return { pending, run };
}

const FieldErrorsContext = React.createContext<Record<string, string>>({});
const PendingContext = React.createContext(false);

/**
 * Formular, das eine Server Action aufruft. Bei Fehlern bleiben die Eingaben
 * erhalten; Feldfehler werden an den Feldern angezeigt.
 */
export function ActionForm<T>({
  action,
  children,
  className,
  redirectTo,
  redirectToPrefix,
  confirmMessage,
  onSuccess,
  showErrorAlert = true,
  resetOnSuccess = false,
  refresh = true,
}: {
  action: (formData: FormData) => Promise<ClientActionResult<T>>;
  children: React.ReactNode;
  className?: string;
  redirectTo?: string | ((data: T | undefined) => string);
  /** Für Server-Komponenten: Weiterleitung zu `${prefix}${data.id}` */
  redirectToPrefix?: string;
  confirmMessage?: string;
  onSuccess?: (data: T | undefined) => void;
  showErrorAlert?: boolean;
  resetOnSuccess?: boolean;
  refresh?: boolean;
}) {
  const router = useRouter();
  const [state, setState] = React.useState<ClientActionResult<T> | null>(null);
  const [pending, startTransition] = React.useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      const res = await runClientAction(() => action(fd));
      setState(res);
      if (res.ok) {
        if (resetOnSuccess) form.reset();
        onSuccess?.(res.data);
        const dataId = (res.data as { id?: string } | undefined)?.id;
        if (redirectToPrefix && dataId) router.push(`${redirectToPrefix}${dataId}`);
        else if (redirectTo) {
          const target = typeof redirectTo === "function" ? redirectTo(res.data) : redirectTo;
          if (target) router.push(target);
        }
        else if (refresh) router.refresh();
      }
    });
  }

  const fieldErrors = state && !state.ok ? state.fieldErrors ?? {} : {};
  return (
    <form onSubmit={onSubmit} className={className} noValidate>
      <FieldErrorsContext.Provider value={fieldErrors}>
        <PendingContext.Provider value={pending}>
          {showErrorAlert && state && !state.ok && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle />
              <AlertDescription className="text-foreground">{state.error}</AlertDescription>
            </Alert>
          )}
          {children}
        </PendingContext.Provider>
      </FieldErrorsContext.Provider>
    </form>
  );
}

export function useFieldError(name: string): string | undefined {
  return React.useContext(FieldErrorsContext)[name];
}

export function SubmitButton({ children, className, variant, size, disabled }: { children: React.ReactNode; className?: string; variant?: React.ComponentProps<typeof Button>["variant"]; size?: React.ComponentProps<typeof Button>["size"]; disabled?: boolean }) {
  const pending = React.useContext(PendingContext);
  return (
    <Button type="submit" disabled={pending || disabled} className={className} variant={variant} size={size}>
      {pending && <Loader2 className="animate-spin" />}
      {children}
    </Button>
  );
}

function FieldShell({ name, label, hint, required, className, children }: { name: string; label?: React.ReactNode; hint?: React.ReactNode; required?: boolean; className?: string; children: React.ReactNode }) {
  const error = useFieldError(name);
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <Label htmlFor={name}>
          {label}
          {required && <span className="ml-0.5 text-destructive">*</span>}
        </Label>
      )}
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function Field({
  name,
  label,
  hint,
  required,
  className,
  ...props
}: Omit<React.ComponentProps<"input">, "name"> & { name: string; label?: React.ReactNode; hint?: React.ReactNode }) {
  const error = useFieldError(name);
  return (
    <FieldShell name={name} label={label} hint={hint} required={required} className={className}>
      <Input id={name} name={name} aria-invalid={!!error || undefined} {...props} />
    </FieldShell>
  );
}

export function TextareaField({ name, label, hint, required, className, ...props }: Omit<React.ComponentProps<"textarea">, "name"> & { name: string; label?: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <FieldShell name={name} label={label} hint={hint} required={required} className={className}>
      <Textarea id={name} name={name} {...props} />
    </FieldShell>
  );
}

export function SelectField({
  name,
  label,
  hint,
  required,
  className,
  options,
  placeholder,
  ...props
}: Omit<React.ComponentProps<"select">, "name"> & {
  name: string;
  label?: React.ReactNode;
  hint?: React.ReactNode;
  options: Record<string, string> | Array<{ value: string; label: string }>;
  placeholder?: string;
}) {
  const error = useFieldError(name);
  const opts = Array.isArray(options) ? options : Object.entries(options).map(([value, label]) => ({ value, label }));
  return (
    <FieldShell name={name} label={label} hint={hint} required={required} className={className}>
      <NativeSelect id={name} name={name} aria-invalid={!!error || undefined} {...props}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {opts.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </NativeSelect>
    </FieldShell>
  );
}

export function CheckboxField({ name, label, hint, className, ...props }: Omit<React.ComponentProps<"input">, "name" | "type"> & { name: string; label: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className={cn("flex items-start gap-2.5 pointer-coarse:min-h-11 pointer-coarse:items-center", className)}>
      <input type="checkbox" id={name} name={name} value="on" className="mt-0.5 size-4 shrink-0 rounded border-input accent-[var(--primary)] pointer-coarse:mt-0 pointer-coarse:size-6" {...props} />
      <div className="grid gap-0.5">
        <Label htmlFor={name} className="font-normal">{label}</Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

/** Einfache Aktionsschaltfläche (z. B. „Sperren“), die eine Server Action ohne Eingaben ausführt. */
export function ActionButton({
  action,
  children,
  confirmMessage,
  variant = "outline",
  size = "sm",
  className,
  redirectTo,
}: {
  action: () => Promise<ClientActionResult>;
  children: React.ReactNode;
  confirmMessage?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  size?: React.ComponentProps<typeof Button>["size"];
  className?: string;
  redirectTo?: string;
}) {
  const { pending, run } = useAction();
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={pending}
      onClick={() => {
        if (confirmMessage && !window.confirm(confirmMessage)) return;
        run(action, { redirectTo });
      }}
    >
      {pending && <Loader2 className="animate-spin" />}
      {children}
    </Button>
  );
}

export function FormSection({ title, description, children, className }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("grid gap-4", className)}>
      <div>
        <h3 className="text-sm font-semibold">{title}</h3>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}
