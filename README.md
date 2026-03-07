# ModelMan 🖨️

> A self-hosted 3D model manager for your home server. Browse, search, rate, tag your `.stl` and `.3mf` files — and send them directly to your **Bambu A1** over LAN.

**Version:** `1.2.0` (March 7, 2026)

---

## Features

| Feature | Details |
|---|---|
| **Auto-indexing** | Drop files in your folder — they're indexed instantly via file watcher |
| **Full-text search** | SQLite FTS5 across names, descriptions, designers, tags |
| **Tag-based browse** | Filter by tags, folders, filetypes; tag cloud navigation |
| **AI auto-tagging** | Rule-based tags from filename + optional Ollama LLM integration |
| **Ratings** | 5-star rating system with aggregate scores |
| **Bambu A1 integration** | Upload via FTPS + start print via MQTT, live status, AMS tracking |
| **Samba cleanup** | Auto-rename, deduplicate, delete junk, move files to library |
| **Thumbnails** | Auto-extracted from .3mf or generated SVG placeholder |
| **Docker** | Single container, multi-stage build, ~120MB image |

---

## Quick Start

### 1. Clone and configure

```bash
git clone <your-repo>/modelman
cd modelman
cp .env.example .env
```

Edit `.env` with your settings.

### 2. Configure Bambu A1

In the **Bambu Handy app** or **Bambu Studio**:
1. Go to **Device → your printer → ... → Lan Mode Printing**
2. Enable **LAN Mode**
3. Note the **IP address**, **Serial number**, and **Access Code**

Add to `.env`:
```
BAMBU_HOST=192.168.1.42
BAMBU_SERIAL=01P00A123456789
BAMBU_ACCESS_CODE=12345678
```

### 3. Configure Samba source folders (optional)

ModelMan does not mount network shares by itself.  
You point it to host folders via compose env vars:

```
SAMBA_1_HOST_PATH=/mnt/nas/prints
SAMBA_2_HOST_PATH=/mnt/nas/downloads
```

These host folders are mapped to:
- `/data/samba/share1`
- `/data/samba/share2`

Notes:
- You do not need to set `SAMBA_DIRS` manually with the default compose file.
- If you skip `SAMBA_1_HOST_PATH` / `SAMBA_2_HOST_PATH`, cleanup still works, but those share slots are empty.

### 4. Run

```bash
docker compose up -d
```

Open **http://your-server-ip:3000** 🎉

---

## Samba Setup Clarified

There are two different scenarios:

1. You already have a NAS/Samba share and want ModelMan to read it.
Use a host mount point (recommended):

```bash
sudo mkdir -p /mnt/nas/prints
sudo mount -t cifs //nas/3dprints /mnt/nas/prints -o username=YOUR_USER,password=YOUR_PASS,uid=1000,gid=1000
```

Then set:
```
SAMBA_1_HOST_PATH=/mnt/nas/prints
```

Optional persistent `/etc/fstab` example:
```
//nas/3dprints /mnt/nas/prints cifs credentials=/root/.smb-3dprints,uid=1000,gid=1000,_netdev 0 0
```

2. This machine itself hosts the Samba share.
No CIFS mount is needed. Just point `SAMBA_1_HOST_PATH` to the local folder that already contains the files.

---

## Cleanup Actions Explained

| Action | What it does |
|---|---|
| `delete-junk` | Removes `.DS_Store`, `Thumbs.db`, `.tmp`, `.bak`, etc. |
| `delete-empty-dir` | Removes directories that are now empty |
| `rename` | Cleans filenames: `batman_bust_v2_FINAL.STL` → `Batman Bust V2 Final.stl` |
| `move-to-library` | Moves model files from Samba shares into your main library |
| `duplicate` | Detects exact duplicates by MD5 checksum and removes them |

The **Cleanup panel** always shows a preview first — nothing runs until you click **Apply**.

Cleanup also runs automatically on the `CLEANUP_CRON` schedule (default: 2am nightly).

---

## AI Auto-tagging with Ollama (Optional)

Run [Ollama](https://ollama.ai) on your home server:

```bash
docker run -d -p 11434:11434 --name ollama ollama/ollama
docker exec -it ollama ollama pull llama3
```

Then in `.env`:
```
OLLAMA_URL=http://192.168.1.xxx:11434
OLLAMA_MODEL=llama3
```

Tags are added automatically on file indexing. You can also re-trigger them from any model's detail page.

---

## Folder Structure in the Container

```
/data/
  models/           ← Your 3D model library (mount your host path here)
    INCOMING/
      New/
      to test/
      to adapt/
      approved/
      garbage/
      assemblies/
  scad/             ← OpenSCAD project storage
  assemblies/       ← Assembly project storage
  thumbnails/       ← Auto-generated thumbnails (Docker volume)
  modelman.db     ← SQLite database (Docker volume)
  logs/
    modelman.log
```

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/models` | List models (filter: `folder`, `tag`, `filetype`, sort, paginate) |
| GET | `/api/models/:id` | Get model detail + print history |
| POST | `/api/models/upload` | Upload .stl/.3mf files |
| PATCH | `/api/models/:id` | Update description, designer, URL |
| POST | `/api/models/:id/rate` | Rate model (1–5) |
| DELETE | `/api/models/:id` | Remove from library |
| GET | `/api/search?q=` | Full-text search |
| GET | `/api/tags` | All tags with counts |
| PUT | `/api/tags/:modelId` | Set tags for a model |
| POST | `/api/tags/:modelId/autotag` | Re-run auto-tagger |
| GET | `/api/bambu/status` | Live printer status + AMS |
| POST | `/api/bambu/print` | Send print job |
| POST | `/api/bambu/pause` | Pause print |
| POST | `/api/bambu/resume` | Resume print |
| POST | `/api/bambu/stop` | Stop print |
| POST | `/api/cleanup/preview` | Dry-run cleanup scan |
| POST | `/api/cleanup/run` | Execute cleanup |
| GET | `/api/cleanup/log` | Cleanup history |
| GET | `/api/stats` | Dashboard stats |

---

## Development

```bash
# Backend (hot reload)
npm install
npm run dev

# Frontend (in separate terminal)
cd client && npm install && npm start
```

---

## Updating

```bash
docker compose pull
docker compose up -d --build
```

Your database and thumbnails are stored in Docker named volumes and persist across updates.
