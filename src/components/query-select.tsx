"use client";

import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { NativeSelect } from "@/components/ui/native-select";

/** Auswahl, die sofort als Adressparameter gilt (z. B. das Jahr) */
export function QuerySelect({ name, value, options, label, className }: { name: string; value: string; options: [string, string][]; label: string; className?: string }) {
  const router = useRouter(), path = usePathname(), params = useSearchParams(), [pending, start] = React.useTransition();
  return (
    <div className={className}>
      <NativeSelect
        aria-label={label} value={value} disabled={pending}
        onChange={(e) => { const next = new URLSearchParams(params); next.set(name, e.target.value); start(() => router.push(`${path}?${next}`, { scroll: false })); }}
      >
        {options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
      </NativeSelect>
    </div>
  );
}
