# Retail Store Map

Interactive US retail store map with three zoom tiers and viewport-based fetching.

## Setup

### Backend

```bash
cd backend
cp stores.csv .          # put the CSV here
npm install
node server.js
# → ✅ Server running on http://localhost:5000
```

### Frontend

```bash
cd frontend
# create .env (already provided):
#   REACT_APP_GOOGLE_MAPS_API_KEY=<your key>
#   REACT_APP_API_URL=http://localhost:5000
npm install
npm start
# → opens http://localhost:3000
```

## Environment Variables

| Variable | Where | Purpose |
|---|---|---|
| `REACT_APP_GOOGLE_MAPS_API_KEY` | `frontend/.env` | Google Maps JS API key |
| `REACT_APP_API_URL` | `frontend/.env` | Backend base URL (default: http://localhost:5000) |
| `PORT` | `backend/.env` | Backend port (default: 5000) |

## Three Zoom Tiers

| Zoom | Tier | What you see |
|---|---|---|
| ≤ 5 | Country (Tier 1) | One circle per state at centroid — "CA 12k", "TX 11k" |
| 6–10 | Regional (Tier 2) | Grid-clustered circles with store counts — click to zoom in |
| ≥ 11 | Street (Tier 3) | Individual store dots with brand initials — click for info popup |

## Filters (sidebar)

- **State** — filter to one state (applied server-side)
- **Brand** — filter by brand initial
- **Status** — Active / unKnown

Filters are applied server-side and respect the current viewport.

## Tech Choices

- **Backend**: Node.js + Express, in-memory store array (134k rows load in ~1s)
- **Clustering**: Simple lat/lng grid bucketing (no external library) — O(n) per request
- **Frontend**: React + `@react-google-maps/api`, custom `OverlayView` markers
- **Caching**: Client-side `Map` keyed by rounded bounds + zoom + filters (evicts at 200 entries)
- **Debouncing**: 300ms lodash debounce on map idle events

## Bugs Fixed (from original code)

1. **`brand_initial` → `brand_name`** — CSV column is `brand_name`, old code read `brand_initial` so every store showed `undefined`
2. **Bounds mismatch** — `getBounds().toJSON()` returns `{north, south, east, west}` but old code used `bounds.ne.lat` etc. → all API calls sent `undefined` lat/lng
3. **Tier detection** — frontend sent `zoom` param but backend checked `tier` param → tier was always `undefined` → fell through to raw store data (no `type` field) → `OverlayView` / Marker had no data to render
4. **State centroids** — old code used the first matching store's lat/lng as the state marker position (random point). Fixed with a hardcoded centroid table for all 50 states + territories
5. **Env variable name** — `.env` had `REACT_APP_GOOGLE_KEY` but `useLoadScript` was given `REACT_APP_GOOGLE_MAPS_API_KEY` → map loaded without a key

## Trade-offs

- **No PostGIS** — in-memory filtering is O(n) on 134k rows; fast enough (<100ms) but wouldn't scale to millions of rows. With more time: SQLite + R*Tree or PostGIS with spatial index.
- **Grid clustering** — simple but deterministic. Supercluster would give better visual results (variable radius, proper zoom-level clustering). Chosen for speed of implementation.
- **Store cap at 2000** — Tier 3 returns at most 2000 stores to avoid browser rendering overload. A real solution would use canvas-based rendering (deck.gl / PixiJS).
- **No WebSocket** — polling on idle is sufficient; live updates would need WS.


