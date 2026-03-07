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

### 3. Mount your Samba shares

Edit `docker-compose.yml` to mount your shares:

```yaml
volumes:
  - /mnt/samba/prints:/data/samba/prints
  - /mnt/samba/downloads:/data/samba/downloads
```

And set in `.env`:
```
SAMBA_DIRS=/data/samba/prints,/data/samba/downloads
```

### 4. Run

```bash
docker compose up -d
```

Open **http://your-server-ip:3000** 🎉

---

## Samba Share Setup (on your server)

Install samba and create a share in `/etc/samba/smb.conf`:

```ini
[3dprints]
   path = /srv/3dprints
   browseable = yes
   read only = no
   guest ok = yes
```

Then mount it:
```bash
# Mount samba share on Linux
sudo mount -t cifs //nas/3dprints /mnt/samba/prints -o guest
```

Or use a permanent `/etc/fstab` entry:
```
//nas/3dprints /mnt/samba/prints cifs guest,uid=1000,gid=1000 0 0
```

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
