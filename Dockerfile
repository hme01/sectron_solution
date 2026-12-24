# syntax=docker/dockerfile:1
# =============================================================================
# Lohnabrechnung – Container-Image (identisch für lokalen Betrieb und Server)
# =============================================================================
FROM node:22-alpine AS base
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false
# Nur für "prisma generate" während des Builds (keine Verbindung)
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build

# --- Alle Abhängigkeiten (für den Build) ------------------------------------
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci

# --- Build -------------------------------------------------------------------
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Der Zwischenspeicher des Baus wird im fertigen Image nicht gebraucht
RUN npx prisma generate && npm run build && rm -rf .next/cache

# --- Nur Laufzeit-Abhängigkeiten ---------------------------------------------
FROM base AS prod-deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci --omit=dev

# --- Laufzeit-Image ----------------------------------------------------------
FROM base AS runner
# pg_dump/pg_restore (Backups) passend zur PostgreSQL-17-Datenbank,
# poppler + Tesseract (deutsch) für die Texterkennung eingescannter PDFs beim Datenimport
RUN apk add --no-cache postgresql17-client tini tzdata poppler-utils tesseract-ocr tesseract-ocr-data-deu
ENV NODE_ENV=production \
    TZ=Europe/Berlin \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    BACKUP_DIR=/app/backups
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json package-lock.json next.config.ts prisma.config.ts tsconfig.json ./
COPY prisma ./prisma
COPY scripts ./scripts
COPY src ./src
# statische Dateien (Logo, Symbole)
COPY public ./public
COPY --from=build /app/src/generated ./src/generated
COPY --from=build --chown=node:node /app/.next ./.next
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh \
 && mkdir -p /app/backups \
 && chown -R node:node /app/backups
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--", "/entrypoint.sh"]
CMD ["web"]
