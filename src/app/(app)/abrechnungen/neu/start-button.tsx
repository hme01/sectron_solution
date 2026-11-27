"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ClientActionResult } from "@/components/forms";

export function StartPayslipButton({ action, label = "Abrechnung starten" }: { action: () => Promise<ClientActionResult<{ id: string }>>; label?: string }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  return (
    <Button size="sm" disabled={pending} onClick={() => start(async () => {
      const r = await action();
      if (r.ok && r.data) router.push(`/abrechnungen/${r.data.id}`);
      else if (!r.ok) toast.error(r.error);
    })}>
      {pending ? <Loader2 className="animate-spin" /> : <Play />} {label}
    </Button>
  );
}
