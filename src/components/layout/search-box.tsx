"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { FileText, HeartPulse, Loader2, Receipt, Search, Upload, User } from "lucide-react";
import type { SearchHit } from "@/lib/records/overview";
import { cn } from "@/lib/utils";

const ICON = { employee: User, payslip: Receipt, insurer: HeartPulse, document: FileText, import: Upload } as const;
const GROUP = { employee: "Mitarbeiter", payslip: "Lohnabrechnungen", insurer: "Krankenkassen", document: "Dokumente", import: "Importe" } as const;
/** Ein Treffer führt ohne Umweg zum Datensatz; Dokumente öffnen sich in einem neuen Tab. */
const target = (h: SearchHit) => ({ employee: "/mitarbeiter/", payslip: "/abrechnungen/", insurer: "/krankenkassen/", document: "/api/dokumente/", import: "/datenimport/" })[h.type] + h.id;

/** Zentrale Suche mit Vorschlägen: Name, Personalnummer, Steuer-ID, SV-Nummer, Krankenkasse, Dokument, Monat, Abrechnungsnummer */
export function SearchBox({ className }: { className?: string }) {
  const router = useRouter(), path = usePathname(), id = React.useId();
  const [q, setQ] = React.useState(""), [hits, setHits] = React.useState<SearchHit[] | null>(null), [active, setActive] = React.useState(0), [openOn, setOpenOn] = React.useState<string | null>(null), [failed, setFailed] = React.useState(false);
  const input = React.useRef<HTMLInputElement>(null), text = q.trim(), open = openOn === path && text.length >= 2;

  React.useEffect(() => {
    if (text.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/suche?q=${encodeURIComponent(text)}`, { signal: stop.signal });
        setHits(res.ok ? ((await res.json()) as SearchHit[]) : []);
        setFailed(!res.ok);
        setActive(0);
      } catch (e) { if ((e as Error).name !== "AbortError") { setHits([]); setFailed(true); } }
    }, 180);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [text]);

  // „/“ springt in die Suche (außer beim Tippen in einem Feld)
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || !input.current?.offsetParent) return;
      e.preventDefault();
      input.current.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (h: SearchHit | undefined) => {
    if (!h) return;
    setOpenOn(null);
    input.current?.blur();
    if (h.type === "document") window.open(target(h), "_blank", "noopener"); else { setQ(""); router.push(target(h)); }
  };
  return (
    <div className={cn("relative", className)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpenOn(null); }}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input} type="search" role="combobox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && hits?.length ? `${id}-${active}` : undefined} aria-label="Alles durchsuchen" autoComplete="off" spellCheck={false}
        placeholder="Suchen: Name, Nummer, Monat …" value={q}
        onChange={(e) => { setQ(e.target.value); setHits(null); setOpenOn(path); }} onFocus={() => setOpenOn(path)}
        onKeyDown={(e) => {
          if (e.key === "Escape") { setOpenOn(null); return; }
          if (!open || !hits?.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); }
          if (e.key === "Enter") { e.preventDefault(); go(hits[active]); }
        }}
        className="h-10 w-full rounded-md border border-input bg-card pl-9 pr-3 text-base text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-brand-orange pointer-coarse:h-11 md:text-sm"
      />
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label="Suchergebnisse" className="absolute right-0 top-full z-50 mt-1 max-h-[70dvh] w-full min-w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border bg-card p-1 text-foreground shadow-xl max-sm:fixed max-sm:inset-x-4 max-sm:top-16 max-sm:w-auto">
          {hits === null && <p className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Suche läuft …</p>}
          {hits?.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">{failed ? "Die Suche ist gerade nicht erreichbar." : `Nichts gefunden zu „${text}“.`}</p>}
          {hits?.map((h, i) => {
            const Icon = ICON[h.type];
            return (
              <React.Fragment key={h.type + h.id}>
                {(i === 0 || hits[i - 1]!.type !== h.type) && <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">{GROUP[h.type]}</p>}
                <button id={`${id}-${i}`} type="button" role="option" aria-selected={i === active} tabIndex={-1} onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)} className={cn("flex w-full cursor-pointer items-start gap-3 rounded-md px-3 py-2 text-left text-sm pointer-coarse:min-h-11", i === active && "bg-muted")}>
                  <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0"><span className="block break-words font-medium">{h.title}</span><span className="block break-words text-xs text-muted-foreground">{h.detail}</span></span>
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
