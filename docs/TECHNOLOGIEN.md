# Verwendete Technologien und Versionen

Stand: November 2026. Alle Versionen sind in `package.json` exakt festgelegt (`package-lock.json` für
reproduzierbare Builds). Es wurden jeweils die aktuellen stabilen Hauptversionen gewählt; Vorabversionen
(z. B. Prisma 8 RC, TypeScript 7) bewusst **nicht**.

| Bereich | Technologie | Version | Zweck |
|---|---|---|---|
| Laufzeit | Node.js | 22 LTS (Image `node:22-alpine`, getestet mit 22.23) | Server |
| Framework | Next.js (App Router, Turbopack) | 16.4.6 | Oberfläche, Server Components, Server Actions, API-Routen |
| UI | React / React DOM | 19.3.1 | Komponenten |
| Sprache | TypeScript | 5.9.3 | Typsicherheit (strict) |
| Styling | Tailwind CSS (+ @tailwindcss/postcss) | 4.3.5 | Design-System |
| UI-Bausteine | shadcn/ui-Muster auf Radix UI (`radix-ui`) | 1.8.1 | Dialoge, Tabs u. a. (barrierearm) |
| Icons | lucide-react | 1.82.0 | Symbole |
| Benachrichtigungen | sonner | 2.0.8 | Toasts |
| Datenbank | PostgreSQL | 17 (Image `postgres:17-alpine`; lokal getestet auch mit 16) | zentrale Datenhaltung |
| ORM | Prisma ORM + `@prisma/adapter-pg` + `pg` | 7.10.1 / 8.23.1 | Datenzugriff, versionierte Migrationen |
| Validierung | zod | 4.6.7 | zentrale Eingabeprüfung |
| Passwort-Hashing | @node-rs/argon2 | 2.2.2 | Argon2id |
| Dezimalarithmetik | decimal.js | 10.6.0 | exakte Geld- und PAP-Berechnung |
| PDF | pdfkit | 0.21.0 | DIN-A4-Lohnabrechnung |
| PDF auslesen | pdfjs-dist | 6.5.438 | Fragebögen, Verträge und Schreiben lesen (Server und Einzelplatz-Version) |
| Texterkennung | Tesseract mit deutschem Sprachpaket, poppler (`pdftoppm`) | aus Alpine, zuletzt geprüft 5.5.5 | Scans und Fotos lesen, Vorschau der PDF-Vorlage – lokal im Container |
| Excel und ZIP | fflate | 0.8.3 | Excel-Dateien, Sicherungspakete, Archive |
| PAP-Generator | fast-xml-parser | 5.12.1 | Übersetzung BMF-XML → TypeScript |
| Tests | Vitest | 5.1.2 | Unit- und Integrationstests |
| Linting | ESLint + eslint-config-next | 9.39.5 / 16.4.6 | Codequalität |
| Skripte | tsx | 4.23.15 | TypeScript-Skripte (Seed, Backup) |
| Container | Docker, Docker Compose | Compose v2.24+ (wegen `!reset`) | lokaler Betrieb und Server |
| Reverse Proxy | Caddy | 2 (Image `caddy:2-alpine`) | HTTPS (Let's Encrypt), HSTS |
| Einzelplatz-Version (Artefakt) | esbuild, tesseract.js mit deutschem Modell | 0.28.2 / 7.0.0 | Bündelung, Texterkennung im Browser ohne Netz – nur Entwicklungsabhängigkeiten, nicht im Docker-Image der Server-Version |
| Backup-Werkzeuge | pg_dump/pg_restore (postgresql17-client) | 17 | Datenbanksicherung |

Externe Datenquelle (nur Entwicklung): BMF-Programmablaufplan als XML und BMF-Prüfschnittstelle für Testfälle.
Im Betrieb benötigt die Anwendung **keinen** Internetzugriff (außer Caddy für Zertifikate).

Hinweis `npm audit`: Eine Meldung in einer Abhängigkeit der Prisma-CLI (`effect`) wurde per `overrides` auf eine
korrigierte Version angehoben; Stand bei Auslieferung: 0 bekannte Schwachstellen.
