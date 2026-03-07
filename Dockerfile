# ── Stage 1: Build React client ───────────────────────────────────────────────
FROM node:20-alpine AS client-builder

WORKDIR /app/client
COPY client/package*.json ./
RUN npm install --legacy-peer-deps

COPY client/ ./
RUN npm run build

# ── Stage 2: Production image ─────────────────────────────────────────────────
FROM node:20-alpine

# System deps for sharp (image processing) and samba tools
RUN apk add --no-cache \
    python3 \
    make \
    g++ \
    vips-dev \
    samba-client \
    openscad \
    curl \
    tzdata \
    && rm -rf /var/cache/apk/*

WORKDIR /app

# Install backend deps
COPY package.json package-lock.json ./
# Don't run postinstall (client already built)
RUN npm install --ignore-scripts --omit=dev
RUN npm rebuild better-sqlite3 --build-from-source && npm rebuild sharp

# Copy source
COPY src/ ./src/

# Copy built client
COPY --from=client-builder /app/client/build ./client/build

# Data volumes
RUN mkdir -p /data/models /data/thumbnails /data/logs

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/stats || exit 1

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "src/server.js"]
