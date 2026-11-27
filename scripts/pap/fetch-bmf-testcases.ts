/**
 * Ruft Referenzergebnisse von der externen Prüfschnittstelle des
 * BMF-Lohnsteuerrechners ab und speichert sie als Test-Fixtures.
 *
 * Die Schnittstelle ist laut BMF ausdrücklich zur Qualitätssicherung eigener
 * Berechnungen bestimmt („Die Externe Schnittstelle ... ist nur für die
 * Überprüfung ihrer Rechnung bestimmt“). Die Tests in
 * tests/unit/lohnsteuer-bmf.test.ts vergleichen die eigene Engine mit diesen
 * amtlichen Ergebnissen.
 *
 * Hinweis: Für 2025 ist der öffentliche Prüf-Zugangscode nicht mehr aktiv; daher
 * werden nur Testfälle für 2026 abgerufen.
 *
 * Aufruf: npm run pap:fetch-testcases   (benötigt Internetzugang)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, "..", "..", "tests", "fixtures");

type Params = Record<string, string | number>;

interface Case {
  year: number;
  label: string;
  params: Params;
  expected?: Record<string, number>;
}

function base(extra: Params): Params {
  return { LZZ: 2, R: 0, ZKF: 0, KVZ: "2.90", PVS: 0, PVZ: 0, PVA: 0, PKV: 0, KRV: 0, ALV: 0, af: 0, f: 1, ...extra };
}

function buildCases(year: number): Case[] {
  const cases: Case[] = [];
  const kvz = year === 2025 ? "2.50" : "2.90";
  const wages = [603, 1200, 2000, 2800, 3500, 4500, 6000, 8000, 10000, 15000, 30000];
  for (const stkl of [1, 2, 3, 4, 5, 6]) {
    for (const w of wages) {
      cases.push({ year, label: `StKl ${stkl}, ${w} €/Monat`, params: base({ STKL: stkl, RE4: w * 100, KVZ: kvz }) });
    }
  }
  if (year === 2026) {
    // Kinderfreibeträge + Kirchensteuer (Bemessungsgrundlage BK)
    for (const stkl of [1, 2, 3, 4]) {
      for (const zkf of [0.5, 1, 2, 3]) {
        cases.push({ year, label: `StKl ${stkl}, ZKF ${zkf}, KiSt, 4200 €`, params: base({ STKL: stkl, RE4: 420000, ZKF: zkf, R: 1 }) });
      }
    }
    // Kirchensteuer ohne Kinder, Soli-Bereich
    for (const w of [5500, 9000, 12000]) cases.push({ year, label: `StKl 1, KiSt, ${w} €`, params: base({ STKL: 1, RE4: w * 100, R: 1 }) });
    // Pflegeversicherung: kinderlos, Sachsen, Abschläge
    cases.push({ year, label: "PV kinderlos 3200 €", params: base({ STKL: 1, RE4: 320000, PVZ: 1 }) });
    cases.push({ year, label: "PV Sachsen 3200 €", params: base({ STKL: 1, RE4: 320000, PVS: 1 }) });
    cases.push({ year, label: "PV Sachsen kinderlos 3200 €", params: base({ STKL: 1, RE4: 320000, PVS: 1, PVZ: 1 }) });
    cases.push({ year, label: "PV 3 Abschläge 3200 €", params: base({ STKL: 3, RE4: 320000, PVA: 3, ZKF: 4 }) });
    // Zusatzbeitrag-Varianten
    for (const z of ["1.70", "3.50"]) cases.push({ year, label: `KVZ ${z} 3800 €`, params: base({ STKL: 1, RE4: 380000, KVZ: z }) });
    // Nicht RV-/AV-pflichtig (z. B. Werkstudent/Rentner)
    cases.push({ year, label: "KRV=1 2600 €", params: base({ STKL: 1, RE4: 260000, KRV: 1 }) });
    cases.push({ year, label: "ALV=1 2600 €", params: base({ STKL: 1, RE4: 260000, ALV: 1 }) });
    cases.push({ year, label: "KRV=1 ALV=1 2600 €", params: base({ STKL: 1, RE4: 260000, KRV: 1, ALV: 1 }) });
    // Freibetrag / Hinzurechnung
    cases.push({ year, label: "Freibetrag 250 €/Monat", params: base({ STKL: 1, RE4: 350000, LZZFREIB: 25000 }) });
    cases.push({ year, label: "Hinzurechnung 400 €/Monat StKl 6", params: base({ STKL: 6, RE4: 50000, LZZHINZU: 40000 }) });
    // Faktorverfahren
    cases.push({ year, label: "StKl 4 Faktor 0,912", params: base({ STKL: 4, RE4: 410000, af: 1, f: "0.912" }) });
    // Tageslohnsteuer (Teilmonat)
    for (const d of [55, 110, 180]) cases.push({ year, label: `Tag ${d} € StKl 1`, params: base({ LZZ: 4, STKL: 1, RE4: d * 100 }) });
    cases.push({ year, label: "Tag 140 € StKl 3 ZKF 1", params: base({ LZZ: 4, STKL: 3, RE4: 14000, ZKF: 1 }) });
    // Privat Kranken-/Pflegeversicherte (PKV=1, Basisbeitrag PKPV, AG-Zuschuss PKPVAGZ – Monatsbeträge in Cent)
    for (const [re4, pkpv, agz, stkl] of [
      [650000, 85000, 42500, 1],
      [650000, 85000, 0, 1],
      [900000, 120000, 60000, 3],
      [480000, 40000, 20000, 4],
      [700000, 95000, 47500, 6],
    ] as const) {
      cases.push({ year, label: `PKV ${re4 / 100} €, Basis ${pkpv / 100} €, AG-Zuschuss ${agz / 100} € StKl ${stkl}`, params: base({ STKL: stkl, RE4: re4, PKV: 1, PKPV: pkpv, PKPVAGZ: agz }) });
    }
    // Ohne KV/RV/AV-Pflicht in dieser Beschäftigung (z. B. kurzfristig, PKV=1 ohne Beiträge)
    cases.push({ year, label: "kurzfristig: KRV=1 ALV=1 PKV=1 PKPV=0, 2.400 €", params: base({ STKL: 1, RE4: 240000, KRV: 1, ALV: 1, PKV: 1, PKPV: 0 }) });
    cases.push({ year, label: "kurzfristig Tageslohn 120 €, KRV=1 ALV=1", params: base({ LZZ: 4, STKL: 1, RE4: 12000, KRV: 1, ALV: 1 }) });
    // Sonstige Bezüge (Einmalzahlungen)
    for (const [jre4, sonstb, stkl] of [
      [3000000, 300000, 1],
      [4800000, 400000, 1],
      [4800000, 400000, 3],
      [9600000, 1000000, 1],
      [2400000, 150000, 5],
    ] as const) {
      cases.push({ year, label: `Sonstiger Bezug ${sonstb / 100} € bei JRE4 ${jre4 / 100} € StKl ${stkl}`, params: base({ STKL: stkl, RE4: Math.round(jre4 / 12), JRE4: jre4, SONSTB: sonstb, R: 1 }) });
    }
  }
  return cases;
}

async function query(c: Case): Promise<Record<string, number>> {
  const qs = new URLSearchParams({ code: `LSt${c.year}ext` });
  for (const [k, v] of Object.entries(c.params)) qs.set(k, String(v));
  const url = `https://www.bmf-steuerrechner.de/interface/${c.year}Version1.xhtml?${qs.toString()}`;
  const res = await fetch(url, { headers: { "User-Agent": "lohn-testfall-abruf/1.0" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${c.label}`);
  const xml = await res.text();
  const errors = [...xml.matchAll(/<eingabe name="(\w+)" value="([^"]*)" status="(?!ok)([^"]*)"/g)];
  if (errors.length) throw new Error(`Eingabefehler bei ${c.label}: ${errors.map((e) => `${e[1]}=${e[2]} (${e[3]})`).join(", ")}`);
  const out: Record<string, number> = {};
  for (const m of xml.matchAll(/<ausgabe name="(\w+)" value="(-?\d+)" type="STANDARD"\/>/g)) out[m[1]] = Number(m[2]);
  if (!("LSTLZZ" in out)) throw new Error(`Keine Ausgabe für ${c.label}: ${xml.slice(0, 300)}`);
  return out;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  for (const year of [2026]) {
    const cases = buildCases(year);
    for (const c of cases) {
      c.expected = await query(c);
      await new Promise((r) => setTimeout(r, 250));
    }
    const file = join(OUT, `bmf-lohnsteuer-${year}.json`);
    writeFileSync(
      file,
      JSON.stringify(
        {
          source: `BMF-Lohnsteuerrechner, externe Prüfschnittstelle ${year}Version1 (abgerufen ${new Date().toISOString().slice(0, 10)})`,
          note: "Beträge in Cent. Eingabeparameter entsprechen den PAP-Bezeichnungen.",
          cases,
        },
        null,
        2,
      ) + "\n",
    );
    console.log(`✔ ${cases.length} Testfälle ${year} -> ${file}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
