# ModelMan — Claude Code Handoff Reference

> This document is a full context brief for continuing development in a new Claude Code session.
> Read this file first before making any changes to the codebase.

---

## What Is ModelMan?

ModelMan is a self-hosted Node.js web application that runs as a Docker container on a home server. It manages a personal library of 3D print model files (`.stl` and `.3mf`), makes them searchable and browsable, and integrates directly with a **Bambu A1** 3D printer over LAN. It also performs automated cleanup tasks on Samba network shares.

The original project was called **PrintVault** — it was fully renamed to **ModelMan** in the same session. If you see any lingering "PrintVault" references, they are bugs.

---

## Tech Stack

| Layer | Technology | Why |
|---|---|---|
| Backend runtime | Node.js 20 | Async I/O suits file watching and MQTT well |
| Web framework | Express 4 | Lightweight, sufficient for a home server app |
| Database | SQLite via `better-sqlite3` | Zero-config, single-file, fast for local use |
| Full-text search | SQLite FTS5 (virtual table) | Built into SQLite, no extra service needed |
| File watching | Chokidar | Reliable cross-platform fs watcher |
| Image processing | Sharp | Generates thumbnail PNGs from SVG templates |
| Printer comms | `mqtt` (MQTTS port 8883) | Bambu printers expose a local MQTT broker |
| File transfer | `basic-ftp` (FTPS port 990) | Bambu printers accept files via FTPS |
| Scheduling | `node-cron` | Nightly cleanup jobs |
| Frontend | React 18 + React Router 6 | SPA served by the same Express server |
| Styling | Plain CSS variables | No Tailwind/framework — fully custom dark theme |
| Fonts | Space Mono + DM Sans | Loaded from Google Fonts in index.html |
| Container | Docker multi-stage build | Stage 1 builds React, Stage 2 is the production image |

---

## Repository Structure

```
modelman/
├── Dockerfile                  # Multi-stage: React build → Node production image
├── docker-compose.yml          # Single-service compose with volume mounts
├── .env.example                # Template for all environment variables
├── package.json                # Backend dependencies
│
├── src/                        # Node.js backend
│   ├── server.js               # Express app entry point, starts watcher + jobs
│   ├── routes/
│   │   ├── models.js           # CRUD for models, upload, download, rate
│   │   ├── tags.js             # Tag management + auto-tag trigger
│   │   ├── search.js           # FTS5 full-text search endpoint
│   │   ├── bambu.js            # Printer control (print, pause, resume, stop)
│   │   ├── cleanup.js          # Preview and run cleanup jobs
│   │   └── stats.js            # Dashboard statistics
│   └── services/
│       ├── database.js         # All SQLite schema, queries, and FTS indexing
│       ├── watcher.js          # Chokidar watches MODELS_DIR, calls indexFile()
│       ├── thumbnail.js        # Extracts .3mf thumbnails or generates SVG placeholders
│       ├── autotag.js          # Rule-based tagging + optional Ollama AI
│       ├── bambu.js            # MQTT connection + FTPS upload + printer state
│       ├── cleanup.js          # Rename, dedup, junk delete, move-to-library logic
│       └── logger.js           # Winston logger (console + file)
│   └── jobs/
│       └── scheduler.js        # node-cron: nightly cleanup at 2am
│
└── client/                     # React frontend
    ├── package.json
    ├── public/index.html        # Loads Google Fonts
    └── src/
        ├── index.js             # React entry point
        ├── index.css            # All CSS: variables, utilities, components
        ├── App.jsx              # Router, sidebar layout, upload modal trigger
        ├── lib/
        │   └── api.js           # All fetch calls to /api/* (modelsApi, bambuApi, etc.)
        ├── components/
        │   ├── ModelCard.jsx    # Grid card: thumbnail, rating stars, tags, badge
        │   └── UploadModal.jsx  # Drag-and-drop file upload with folder selection
        └── pages/
            ├── Dashboard.jsx    # Stats cards, top rated, recently added, tag cloud
            ├── Library.jsx      # Grid/list browse with folder, tag, type, sort filters
            ├── ModelDetail.jsx  # Full model view: edit meta, rate, tag, print history
            ├── BambuPanel.jsx   # Live printer status, temps, AMS slots, controls
            ├── CleanupPanel.jsx # Dry-run preview → apply cleanup actions
            └── SearchPage.jsx   # Full-text search input + results grid
```

---

## Database Schema (SQLite)

### `models` table
Primary store for all indexed files. Key fields: `id` (UUID), `filepath` (unique), `filetype` (stl/3mf), `checksum` (MD5), `thumbnail` (URL path), `rating`, `rating_count`, `print_count`, `folder` (relative path within MODELS_DIR).

### `models_fts` virtual table (FTS5)
Mirrors `name`, `description`, `designer`, `folder`, `tags` for full-text search. Updated via `rebuildFts(modelId)` whenever a model or its tags change.

### `tags` + `model_tags`
Many-to-many. Tags are stored lowercase. `setModelTags(modelId, tagsArray)` replaces all tags atomically and calls `rebuildFts`.

### `print_jobs`
History of prints sent to the Bambu printer. Linked to `models` via `model_id`.

### `cleanup_log`
Audit trail of every rename, delete, move, and dedup action performed.

---

## Key Environment Variables

```bash
MODELS_DIR          # Host path mounted to /data/models — the main library
WATCH_DIRS          # Comma-separated dirs to watch (defaults to MODELS_DIR)
SAMBA_DIRS          # Comma-separated Samba share paths to clean
BAMBU_HOST          # LAN IP of the Bambu A1 (e.g. 192.168.1.42)
BAMBU_SERIAL        # Device serial (e.g. 01P00A123456789)
BAMBU_ACCESS_CODE   # 8-char code from Bambu app → Device → LAN Mode
BAMBU_FTP_PORT      # Default 990 (FTPS)
CLEANUP_CRON        # Cron schedule, default "0 2 * * *" (2am daily)
OLLAMA_URL          # Optional: http://host:11434 for AI auto-tagging
OLLAMA_MODEL        # Optional: llama3 (default)
DB_PATH             # Default /data/modelman.db
THUMBNAIL_DIR       # Default /data/thumbnails
```

---

## How Core Features Work

### File Indexing
1. Chokidar watches `WATCH_DIRS` for `.stl` and `.3mf` files
2. On `add` or `change`, `watcher.js` calls `indexFile(filepath)`
3. `indexFile` computes MD5 checksum, extracts folder path, calls `upsertModel()` in the DB
4. Thumbnail is generated (extracted from `.3mf` zip or SVG placeholder via Sharp)
5. `autoTagModel()` runs in the background — applies pattern rules, optionally calls Ollama
6. `rebuildFts()` updates the FTS5 virtual table

### Bambu A1 Printing
1. On app start, if `BAMBU_HOST` is set, `bambu.js` opens an MQTTS connection on port 8883
2. It subscribes to `device/{SERIAL}/report` for live telemetry (temps, progress, AMS)
3. To print: `basic-ftp` uploads the file to `/cache/` on the printer via FTPS (port 990)
4. Then an MQTT `project_file` command is published to `device/{SERIAL}/request`
5. Status polling happens via the persistent MQTT subscription (no HTTP polling needed)

### Cleanup Pipeline
All cleanup functions in `services/cleanup.js` accept a `dryRun` boolean:
- `deleteJunk()` — matches filenames against `JUNK_PATTERNS` regex array
- `renameFiles()` — strips underscores/dashes, title-cases, lowercases extension
- `moveToLibrary()` — moves model files from Samba dirs into `MODELS_DIR` and re-indexes
- `deduplicateDir()` — MD5-based, keeps first occurrence, removes subsequent duplicates
- `runFullCleanup()` — runs all four in sequence across all configured dirs

The API route at `POST /api/cleanup/preview` runs with `dryRun=true`. The UI always shows the preview before allowing `POST /api/cleanup/run`.

### Auto-tagging
`services/autotag.js` runs two passes:
1. **Rule-based**: 20+ regex patterns matched against the filename (e.g. `/organizer|holder/i` → tags `['organizer', 'storage']`)
2. **Ollama** (if `OLLAMA_URL` is set): sends name + description to a local LLM, parses the JSON array response
Tags from both passes are merged with any existing tags (non-destructive).

---

## What Has NOT Been Built Yet

These features were discussed or implied but not implemented — good candidates for next steps:

- **3MF plate selection UI** — the print API accepts `plateId` but there's no UI to pick which plate to print from a multi-plate `.3mf`
- **Drag-to-reorder / bulk tag editor** — can only edit one model at a time currently
- **Samba share mounting** — the app expects shares to already be mounted on the host; no automount logic
- **User authentication** — the app has no login/auth; fine for a home LAN, not for exposure to the internet
- **Print queue** — jobs are sent immediately; no queue to schedule multiple prints
- **Model 3D preview** — thumbnails are either extracted from `.3mf` or a styled placeholder; no actual STL renderer (Three.js would be the natural choice)
- **Thingiverse / Printables import** — source URLs are stored but there's no scraper/importer
- **Mobile responsive tweaks** — the sidebar layout is not optimised for small screens

---

## Running Locally (Without Docker)

```bash
# Terminal 1 — backend
npm install
npm run dev        # nodemon src/server.js on port 3000

# Terminal 2 — frontend
cd client
npm install
npm start          # CRA dev server on port 3001, proxies /api to port 3000
```

Set environment variables in a `.env` file at the project root.

---

## Building & Deploying

```bash
# Build image
docker compose build

# Start
docker compose up -d

# Logs
docker compose logs -f

# Rebuild after code changes
docker compose up -d --build
```

Data persists in two Docker named volumes: `modelman_db` (SQLite + logs) and `modelman_thumbs` (thumbnails). Your model files live on the host path you set in `MODELS_DIR`.

---

## Known Gotchas

- **`adm-zip` is not in package.json** — `thumbnail.js` does a runtime `require('adm-zip')` for `.3mf` extraction. Add it: `npm install adm-zip`
- **Sharp native binaries** — if the Docker build fails on ARM (e.g. Raspberry Pi), add `--platform linux/arm64` to the build command or use `sharp`'s pre-built binaries
- **Bambu firmware updates** — Bambu occasionally changes their MQTT topic structure. If telemetry stops working, check `handlePrinterMessage()` in `src/services/bambu.js`
- **FTS on first run** — existing files in MODELS_DIR are indexed on startup via Chokidar's `ignoreInitial: false`, but the FTS table only populates after `rebuildFts()` is called, which happens at the end of `indexFile()`. Give it a minute on large libraries
- **Samba volume mounts** — Docker on Linux can mount Samba shares directly in `docker-compose.yml` using the `cifs` driver, but it requires the `cifs-utils` package on the host and credentials in a secrets file
