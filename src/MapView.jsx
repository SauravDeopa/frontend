import {
  GoogleMap,
  OverlayView,
  InfoWindow,
  useLoadScript,
} from "@react-google-maps/api";
import { useState, useCallback, useRef, useEffect } from "react";
import debounce from "lodash.debounce";
import { fetchStores } from "./api";
import { getCacheKey, getCached, setCache } from "./cache";

// ─── Map style ───────────────────────────────────────────────────────────────
const mapContainerStyle = { width: "100%", height: "100vh" };
const defaultCenter = { lat: 39.5, lng: -98.35 };
const defaultZoom = 4;

// ─── Zoom → tier ─────────────────────────────────────────────────────────────
const getZoomTier = (zoom) => {
  if (zoom <= 5) return "state";
  if (zoom <= 10) return "cluster";
  return "store";
};

// ─── Color per tier ──────────────────────────────────────────────────────────
const TIER_COLORS = {
  state: { bg: "#1a73e8", text: "#fff", border: "#1558b0" },
  cluster: { bg: "#34a853", text: "#fff", border: "#1e7e34" },
  store: { bg: "#ea4335", text: "#fff", border: "#b31412" },
};

// ─── Custom circle marker rendered via OverlayView ────────────────────────────
function CircleMarker({ position, label, size = 48, colors, onClick }) {
  return (
    <OverlayView
      position={position}
      mapPaneName={OverlayView.OVERLAY_MOUSE_TARGET}
      getPixelPositionOffset={(w, h) => ({ x: -w / 2, y: -h / 2 })}
    >
      <div
        onClick={onClick}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          backgroundColor: colors.bg,
          border: `2px solid ${colors.border}`,
          color: colors.text,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: size > 52 ? 11 : 10,
          fontWeight: "bold",
          fontFamily: "sans-serif",
          cursor: "pointer",
          boxShadow: "0 2px 6px rgba(0,0,0,0.3)",
          userSelect: "none",
          whiteSpace: "nowrap",
          padding: "0 4px",
        }}
      >
        {label}
      </div>
    </OverlayView>
  );
}

// ─── Brand logo marker for Tier 3 ────────────────────────────────────────────
function StoreMarker({ position, brand, onClick }) {
  return (
    <OverlayView
      position={position}
      mapPaneName={OverlayView.OVERLAY_MOUSE_TARGET}
      getPixelPositionOffset={() => ({ x: -18, y: -18 })}
    >
      <div
        onClick={onClick}
        title={brand}
        style={{
          width: 36,
          height: 36,
          borderRadius: "50%",
          backgroundColor: "#ea4335",
          border: "2px solid #fff",
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 10,
          fontWeight: "bold",
          fontFamily: "sans-serif",
          cursor: "pointer",
          boxShadow: "0 2px 4px rgba(0,0,0,0.4)",
          userSelect: "none",
        }}
      >
        {brand ? brand.slice(0, 2).toUpperCase() : "?"}
      </div>
    </OverlayView>
  );
}

// ─── Filter sidebar ──────────────────────────────────────────────────────────
function FilterSidebar({ filters, onChange, meta }) {
  return (
    <div style={{
      position: "absolute", top: 10, left: 10, zIndex: 10,
      background: "#fff", borderRadius: 8, padding: 16,
      boxShadow: "0 2px 10px rgba(0,0,0,0.2)", minWidth: 200,
      fontFamily: "sans-serif", fontSize: 13,
    }}>
      <div style={{ fontWeight: "bold", marginBottom: 10, fontSize: 14 }}>Filters</div>

      <label style={{ display: "block", marginBottom: 6 }}>State</label>
      <select
        value={filters.state}
        onChange={(e) => onChange({ ...filters, state: e.target.value })}
        style={{ width: "100%", marginBottom: 10, padding: "4px 6px" }}
      >
        <option value="">All States</option>
        {meta.states.map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>

      <label style={{ display: "block", marginBottom: 6 }}>Brand</label>
      <select
        value={filters.brand}
        onChange={(e) => onChange({ ...filters, brand: e.target.value })}
        style={{ width: "100%", marginBottom: 10, padding: "4px 6px" }}
      >
        <option value="">All Brands</option>
        {meta.brands.map((b) => (
          <option key={b} value={b}>{b}</option>
        ))}
      </select>

      <label style={{ display: "block", marginBottom: 6 }}>Status</label>
      <select
        value={filters.status}
        onChange={(e) => onChange({ ...filters, status: e.target.value })}
        style={{ width: "100%", marginBottom: 10, padding: "4px 6px" }}
      >
        <option value="">All Statuses</option>
        {meta.statuses.map((s) => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>

      <button
        onClick={() => onChange({ state: "", brand: "", status: "" })}
        style={{
          width: "100%", padding: "6px 0", background: "#ea4335",
          color: "#fff", border: "none", borderRadius: 4, cursor: "pointer",
        }}
      >
        Clear Filters
      </button>
    </div>
  );
}

// ─── Zoom tier badge ──────────────────────────────────────────────────────────
function TierBadge({ tier }) {
  const labels = { state: "Tier 1 — Country", cluster: "Tier 2 — Regional", store: "Tier 3 — Street" };
  const colors = { state: "#1a73e8", cluster: "#34a853", store: "#ea4335" };
  return (
    <div style={{
      position: "absolute", top: 10, right: 10, zIndex: 10,
      background: colors[tier] || "#333", color: "#fff",
      borderRadius: 6, padding: "6px 12px", fontFamily: "sans-serif",
      fontSize: 12, fontWeight: "bold", boxShadow: "0 2px 6px rgba(0,0,0,0.2)",
    }}>
      {labels[tier] || tier}
    </div>
  );
}

// ─── Main MapView ─────────────────────────────────────────────────────────────
export default function MapView() {
  const { isLoaded, loadError } = useLoadScript({
    googleMapsApiKey: process.env.REACT_APP_GOOGLE_MAPS_API_KEY,
  });

  const [markers, setMarkers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [tier, setTier] = useState("state");
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({ state: "", brand: "", status: "" });
  const [meta, setMeta] = useState({ states: [], brands: [], statuses: [] });

  const mapRef = useRef(null);
  const filtersRef = useRef(filters);

  // Keep ref in sync so debounced function always sees latest filters
  useEffect(() => { filtersRef.current = filters; }, [filters]);

  // Load filter dropdown data once
  useEffect(() => {
    const BASE = process.env.REACT_APP_API_URL || "http://localhost:5000";
    Promise.all([
      fetch(`${BASE}/meta/states`).then((r) => r.json()),
      fetch(`${BASE}/meta/brands`).then((r) => r.json()),
      fetch(`${BASE}/meta/statuses`).then((r) => r.json()),
    ]).then(([states, brands, statuses]) => setMeta({ states, brands, statuses }));
  }, []);

  const onLoad = (map) => { mapRef.current = map; };

  // ─── Debounced fetch ────────────────────────────────────────────────────────
  const fetchData = useCallback(
    debounce(async (bounds, zoom) => {
      const currentFilters = filtersRef.current;
      const key = getCacheKey(bounds, zoom) + JSON.stringify(currentFilters);
      const cached = getCached(key);
      if (cached) { setMarkers(cached); return; }

      setLoading(true);
      try {
        const data = await fetchStores(bounds, zoom, currentFilters);
        const normalized = Array.isArray(data) ? data : data.stores || [];
        setMarkers(normalized);
        setCache(key, normalized);
      } catch (err) {
        console.error("API error:", err);
      } finally {
        setLoading(false);
      }
    }, 300),
    []
  );

  useEffect(() => () => fetchData.cancel(), [fetchData]);

  // Re-fetch when filters change
  useEffect(() => {
    if (!mapRef.current) return;
    const boundsObj = mapRef.current.getBounds();
    if (!boundsObj) return;
    const b = boundsObj.toJSON(); // {north, south, east, west}
    const zoom = mapRef.current.getZoom();
    const bounds = { ne: { lat: b.north, lng: b.east }, sw: { lat: b.south, lng: b.west } };
    fetchData(bounds, zoom);
  }, [filters]);

  // ─── onIdle: called after pan/zoom settles ──────────────────────────────────
  const onIdle = () => {
    if (!mapRef.current) return;
    const boundsObj = mapRef.current.getBounds();
    if (!boundsObj) return;

    const b = boundsObj.toJSON(); // {north, south, east, west}
    const zoom = mapRef.current.getZoom();

    // ✅ FIXED: correct mapping from toJSON() output to our API params
    const bounds = {
      ne: { lat: b.north, lng: b.east },
      sw: { lat: b.south, lng: b.west },
    };

    setTier(getZoomTier(zoom));
    setSelected(null); // close info window on move
    fetchData(bounds, zoom);
  };

  const handleFilterChange = (newFilters) => {
    setFilters(newFilters);
  };

  if (loadError) return <div style={{ padding: 20, color: "red" }}>Map failed to load: {loadError.message}</div>;
  if (!isLoaded) return <div style={{ padding: 20 }}>Loading map…</div>;

  const tierColors = TIER_COLORS[tier] || TIER_COLORS.cluster;

  return (
    <div style={{ position: "relative" }}>
      <FilterSidebar filters={filters} onChange={handleFilterChange} meta={meta} />
      <TierBadge tier={tier} />

      {loading && (
        <div style={{
          position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)",
          zIndex: 10, background: "rgba(0,0,0,0.7)", color: "#fff",
          padding: "6px 14px", borderRadius: 20, fontSize: 12, fontFamily: "sans-serif",
        }}>
          Loading…
        </div>
      )}

      <GoogleMap
        zoom={defaultZoom}
        center={defaultCenter}
        mapContainerStyle={mapContainerStyle}
        onLoad={onLoad}
        onIdle={onIdle}
        options={{ gestureHandling: "greedy" }}
      >
        {/* ── Tier 1: state markers ── */}
        {tier === "state" && markers.map((m, i) => (
          <CircleMarker
            key={i}
            position={{ lat: m.lat, lng: m.lng }}
            label={m.displayLabel || m.label}
            size={56}
            colors={TIER_COLORS.state}
            onClick={() => {
              if (mapRef.current) {
                mapRef.current.panTo({ lat: m.lat, lng: m.lng });
                mapRef.current.setZoom(7);
              }
            }}
          />
        ))}

        {/* ── Tier 2: cluster markers ── */}
        {tier === "cluster" && markers.map((m, i) => (
          <CircleMarker
            key={i}
            position={{ lat: m.lat, lng: m.lng }}
            label={m.displayLabel || String(m.count)}
            size={44}
            colors={TIER_COLORS.cluster}
            onClick={() => {
              if (mapRef.current) {
                mapRef.current.panTo({ lat: m.lat, lng: m.lng });
                mapRef.current.setZoom(mapRef.current.getZoom() + 2);
              }
            }}
          />
        ))}

        {/* ── Tier 3: individual store markers ── */}
        {tier === "store" && markers.map((m, i) => (
          <StoreMarker
            key={i}
            position={{ lat: m.lat, lng: m.lng }}
            brand={m.brand}
            onClick={() => setSelected(m)}
          />
        ))}

        {/* ── Info window for selected store ── */}
        {selected && tier === "store" && (
          <InfoWindow
            position={{ lat: selected.lat, lng: selected.lng }}
            onCloseClick={() => setSelected(null)}
          >
            <div style={{ fontFamily: "sans-serif", fontSize: 13, lineHeight: 1.6, minWidth: 160 }}>
              <div style={{ fontWeight: "bold", fontSize: 15, marginBottom: 4 }}>
                {selected.brand}
              </div>
              <div>📍 {selected.city}, {selected.state}</div>
              <div>
                Status:{" "}
                <span style={{ color: selected.status?.toLowerCase() === "active" ? "#34a853" : "#ea4335" }}>
                  {selected.status}
                </span>
              </div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>
    </div>
  );
}
