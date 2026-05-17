import express from "express";
import cors from "cors";
import { loadData, getStores } from "./DataLoader.js";

const app = express();
app.use(cors());

// ─── State centroids (approximate geographic centers) ───────────────────────
const STATE_CENTROIDS = {
  alabama: [32.806671, -86.791130], alaska: [61.370716, -152.404419],
  arizona: [33.729759, -111.431221], arkansas: [34.969704, -92.373123],
  california: [36.116203, -119.681564], colorado: [39.059811, -105.311104],
  connecticut: [41.597782, -72.755371], delaware: [39.318523, -75.507141],
  florida: [27.766279, -81.686783], georgia: [33.040619, -83.643074],
  hawaii: [21.094318, -157.498337], idaho: [44.240459, -114.478828],
  illinois: [40.349457, -88.986137], indiana: [39.849426, -86.258278],
  iowa: [42.011539, -93.210526], kansas: [38.526600, -96.726486],
  kentucky: [37.668140, -84.670067], louisiana: [31.169960, -91.867805],
  maine: [44.693947, -69.381927], maryland: [39.063946, -76.802101],
  massachusetts: [42.230171, -71.530106], michigan: [43.326618, -84.536095],
  minnesota: [45.694454, -93.900192], mississippi: [32.741646, -89.678696],
  missouri: [38.456085, -92.288368], montana: [46.921925, -110.454353],
  nebraska: [41.125370, -98.268082], nevada: [38.313515, -117.055374],
  "new hampshire": [43.452492, -71.563896], "new jersey": [40.298904, -74.521011],
  "new mexico": [34.840515, -106.248482], "new york": [42.165726, -74.948051],
  "north carolina": [35.630066, -79.806419], "north dakota": [47.528912, -99.784012],
  ohio: [40.388783, -82.764915], oklahoma: [35.565342, -96.928917],
  oregon: [44.572021, -122.070938], pennsylvania: [40.590752, -77.209755],
  "rhode island": [41.680893, -71.511780], "south carolina": [33.856892, -80.945007],
  "south dakota": [44.299782, -99.438828], tennessee: [35.747845, -86.692345],
  texas: [31.054487, -97.563461], utah: [40.150032, -111.862434],
  vermont: [44.045876, -72.710686], virginia: [37.769337, -78.169968],
  washington: [47.400902, -121.490494], "west virginia": [38.491226, -80.954453],
  wisconsin: [44.268543, -89.616508], wyoming: [42.755966, -107.302490],
  "district of columbia": [38.897438, -77.026817],
  "puerto rico": [18.220833, -66.590149],
  guam: [13.444304, 144.793731],
  "virgin islands": [18.335765, -64.896335],
  "american samoa": [-14.270972, -170.132217],
  "northern mariana islands": [15.0979, 145.6739],
};

const formatCount = (n) => {
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
};

// ─── Zoom → tier ────────────────────────────────────────────────────────────
const getTier = (zoom) => {
  const z = parseInt(zoom, 10);
  if (z <= 5) return "state";
  if (z <= 10) return "cluster";
  return "store";
};

// ─── Filter stores by viewport bounds ───────────────────────────────────────
const filterByBounds = (stores, neLat, neLng, swLat, swLng) =>
  stores.filter(
    (s) => s.lat <= neLat && s.lat >= swLat && s.lng <= neLng && s.lng >= swLng
  );

// ─── Tier 1: one marker per state at centroid ────────────────────────────────
const getStateData = (stores) => {
  const map = {};
  stores.forEach((s) => {
    const key = s.state.toLowerCase();
    if (!map[key]) {
      const centroid = STATE_CENTROIDS[key];
      map[key] = {
        lat: centroid ? centroid[0] : s.lat,
        lng: centroid ? centroid[1] : s.lng,
        count: 0,
        label: s.state.toUpperCase().slice(0, 2), // e.g. "CA"
        state: s.state,
        type: "state",
      };
    }
    map[key].count++;
  });

  return Object.values(map).map((s) => ({
    ...s,
    displayLabel: `${s.label} ${formatCount(s.count)}`,
  }));
};

// ─── Tier 2: grid-based clustering ──────────────────────────────────────────
const getClusterData = (stores, zoom) => {
  // Tighter grid as zoom increases
  const size = zoom <= 7 ? 3 : zoom <= 9 ? 1.5 : 0.75;
  const grid = {};

  stores.forEach((s) => {
    const key = `${Math.floor(s.lat / size)}-${Math.floor(s.lng / size)}`;
    if (!grid[key]) {
      grid[key] = { sumLat: 0, sumLng: 0, count: 0, type: "cluster" };
    }
    grid[key].sumLat += s.lat;
    grid[key].sumLng += s.lng;
    grid[key].count++;
  });

  return Object.values(grid).map((c) => ({
    lat: c.sumLat / c.count,   // centroid of cluster
    lng: c.sumLng / c.count,
    count: c.count,
    displayLabel: formatCount(c.count),
    type: "cluster",
  }));
};

// ─── Tier 3: individual stores (capped to avoid browser overload) ────────────
const getStoreData = (stores) =>
  stores.slice(0, 2000).map((s) => ({
    lat: s.lat,
    lng: s.lng,
    brand: s.brand,
    city: s.city,
    state: s.state,
    status: s.status,
    id: s.id,
    type: "store",
  }));

// ─── Routes ──────────────────────────────────────────────────────────────────
app.get("/", (req, res) => res.json({ status: "ok", message: "Store API running" }));

app.get("/stores", (req, res) => {
  const { ne_lat, ne_lng, sw_lat, sw_lng, zoom, state, brand, status } = req.query;

  const allStores = getStores();
  if (!allStores.length) return res.json([]);

  // Require bounds
  if (!ne_lat || !sw_lat) {
    return res.status(400).json({ error: "Missing bounds params" });
  }

  const neLat = parseFloat(ne_lat);
  const neLng = parseFloat(ne_lng);
  const swLat = parseFloat(sw_lat);
  const swLng = parseFloat(sw_lng);
  const zoomNum = parseInt(zoom, 10) || 4;

  let filtered = filterByBounds(allStores, neLat, neLng, swLat, swLng);

  // Apply optional sidebar filters
  if (state) {
    const s = state.toLowerCase();
    filtered = filtered.filter((x) => x.state.toLowerCase() === s);
  }
  if (brand) {
    const b = brand.toUpperCase();
    filtered = filtered.filter((x) => x.brand.toUpperCase() === b);
  }
  if (status) {
    const st = status.toLowerCase();
    filtered = filtered.filter((x) => x.status.toLowerCase() === st);
  }

  const tier = getTier(zoomNum);

  if (tier === "state") return res.json(getStateData(filtered));
  if (tier === "cluster") return res.json(getClusterData(filtered, zoomNum));
  return res.json(getStoreData(filtered));
});

// ─── Meta endpoints for filter dropdowns ────────────────────────────────────
app.get("/meta/states", (req, res) => {
  const stores = getStores();
  const states = [...new Set(stores.map((s) => s.state))].sort();
  res.json(states);
});

app.get("/meta/brands", (req, res) => {
  const stores = getStores();
  const brands = [...new Set(stores.map((s) => s.brand))].sort();
  res.json(brands);
});

app.get("/meta/statuses", (req, res) => {
  const stores = getStores();
  const statuses = [...new Set(stores.map((s) => s.status))].sort();
  res.json(statuses);
});

// ─── Start ───────────────────────────────────────────────────────────────────
loadData().then(() => {
  const port = process.env.PORT || 5000;
  app.listen(port, () => console.log(`✅ Server running on http://localhost:${port}`));
});
