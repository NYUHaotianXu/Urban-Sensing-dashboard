import React, { useMemo, useState, useRef, useCallback } from "react";
import { iconMap } from "@/iconMap";
import L from "leaflet";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import { MapPin, Camera, Gauge, Activity, Clock, Layers, PlayCircle, Filter, Upload } from "lucide-react";
import "leaflet.heat";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  AreaChart,
  Area,
} from "recharts";

type TimeRangeKey = "24h" | "7d" | "all"; // For dashboard demo

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

/* =========================
 * Time utilities
 * =======================*/
function toMs(t: string | undefined | null): number | null {
  if (!t) return null;
  const ms = Date.parse(t);
  return Number.isFinite(ms) ? ms : null;
}

function getSceneAnchorMs(sceneInfo: any): number {
  // 1) Prefer the max timestamp from events
  const eventTimes: number[] = (sceneInfo?.events ?? [])
    .map((e: any) => toMs(e?.time))
    .filter((v: number | null): v is number => v !== null);

  // 2) Otherwise use the max timestamp from time_series
  const seriesTimes: number[] = (sceneInfo?.time_series?.signals ?? [])
    .map((s: any) => toMs(s?.t))
    .filter((v: number | null): v is number => v !== null);

  // 3) Otherwise fallback to time_window.end_time
  const twEnd = toMs(sceneInfo?.time_window?.end_time);

  const candidates = [...eventTimes, ...seriesTimes];
  if (candidates.length > 0) return Math.max(...candidates);
  if (twEnd !== null) return twEnd;

  // 4) Final fallback: current time (never breaks)
  return Date.now();
}

function getCutoffMs(anchorMs: number, range: TimeRangeKey): number {
  if (range === "24h") return anchorMs - DAY;
  if (range === "7d") return anchorMs - 7 * DAY;
  return -Infinity; // all
}

/* =========================
 * Type definitions (keep yours) + Level2 types
 * =======================*/
type Run = { id: string; label: string; start: string; durationMin: number; operator: string };
type TsPoint = { t: string; speed: number; accel: number };

type EventItem = {
  id?: string;
  time: string;
  time_iso?: string; // ✅ Full ISO used for filtering/anchor
  type: string;
  category: "Dynamic" | "Surface";
  score: number;
  lat: number;
  lon: number;
  severity_level?: "low" | "medium" | "high";
  local_metrics?: {
    avg_speed: number;
    max_speed: number;
    gyro_peak?: number;
  };
  local_series?: {
    signals: {
      dt: number;
      speed: number;
      acc_x?: number;
      acc_y?: number;
      gyro_z?: number;
    }[];
  };
};

type CameraThumb = { t: string; url: string };
type KPIs = { avgSpeed: string; maxSpeed: string; eventsTotal: number; braking: number; surfaceIssues: number };

type FrameJSON = {
  timestamp: string;
  gps?: { lat: number; lon: number; speed?: number; altitude?: number };
  imu?: { acc_x?: number; acc_y?: number; acc_z?: number; gyro_x?: number; gyro_y?: number; gyro_z?: number };
};

type AnnoFile = {
  timestamp: string; // aligned with frame timestamp
  events: { type: string; severity?: number; score?: number; lat?: number; lon?: number }[];
};

type IndexJSON = {
  scenes: { scene_id: string; area: string; start_time: string; end_time: string; operator?: string }[];
};

import { useEffect } from "react";

/* =========================
 * Small helpers
 * =======================*/
function normalizeIconKey(s: string): string {
  // Keep underscores, remove spaces and hyphens, normalize to lowercase
  return s.toLowerCase().replace(/\s+/g, "").replace(/-/g, "_");
}

function shortType(type: string): string {
  const map: Record<string, string> = {
    sudden_braking: "brake",
    gps_drift: "drift",
    vibration_spike: "vibration",
    road_bump: "bump",
    lane_faded: "lane",
    uneven_manhole: "manhole",
    manhole: "manhole",
    pothole: "pothole",
    crack: "crack",
  };
  const key = type.toLowerCase().replace(/\s+/g, "_");
  return map[key] ?? key.split("_").pop() ?? key;
}

function rowIdFromTime(time: string): string {
  return `event-${time.replace(/[:.]/g, "-")}`;
}

function scrollRowIntoView(time: string) {
  const row = document.getElementById(rowIdFromTime(time));
  if (!row) return;

  // Find the scroll container that holds the table (right event list)
  const container = row.closest(".overflow-y-auto");
  if (!container) return;

  const rowRect = row.getBoundingClientRect();
  const containerRect = container.getBoundingClientRect();

  // Scroll only inside the table container, not the whole page
  const offset =
    rowRect.top - containerRect.top - containerRect.height / 2 + rowRect.height / 2;
  container.scrollBy({ top: offset, behavior: "smooth" });
}

/* =========================
 * Level2 loader
 * =======================*/
async function fetchJSON<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r.json();
}

async function loadSceneData(sceneId: string) {
  const base = `/data/${sceneId}`;
  const sceneInfo = await fetchJSON<any>(`${base}/scene_info.json`);
  console.log("✅ Loaded Level-2 scene:", sceneInfo.scene_id);

  // Event mapping (standardize time + category)
  const events: EventItem[] = (sceneInfo.events ?? []).map((e: any) => {
    const iso = e.time ?? ""; // e.g. "2025-11-10T21:36:30Z"
    const hms = iso.includes("T") ? iso.split("T")[1].slice(0, 8) : (iso ?? "").slice(0, 8);

    return {
      id: e.id ?? "",
      time: hms, // for display
      time_iso: iso, // ✅ for filtering/anchor
      type: e.type ?? "unknown",
      category: e.category
        ? e.category.charAt(0).toUpperCase() + e.category.slice(1)
        : /braking|drift|vibration/i.test(e.type)
        ? "Dynamic"
        : "Surface",
      score: e.severity ?? e.score ?? 0.8,
      severity_level: e.severity_level ?? "medium",
      lat: e.position?.lat ?? 0,
      lon: e.position?.lon ?? 0,
      local_metrics: e.local_metrics ?? null,
      local_series: e.local_series ?? null,
    };
  });

  return {
    summary: sceneInfo.summary ?? {},
    events,
    heatmap: sceneInfo.heatmap ?? {},
    timeSeries: sceneInfo.time_series ?? {},
    meta: {
      scene_id: sceneInfo.scene_id,
      area: sceneInfo.area,
      city: sceneInfo.city,
      state: sceneInfo.state,
    },
    sceneStartISO: sceneInfo.time_window?.start_time ?? sceneInfo.start_time ?? "",
  };
}

/* =========================
 * Heatmap Layer component
 * =======================*/
import { useMap } from "react-leaflet";

function MapAutoResize() {
  const map = useMap();
  React.useEffect(() => {
    const timeout = setTimeout(() => {
      map.invalidateSize();
    }, 400); // wait for container to stabilize, then refresh size
    return () => clearTimeout(timeout);
  }, [map]);
  return null;
}

function HeatmapLayer({
  points,
  visible = true,
}: {
  points: { lat: number; lon: number; weight?: number }[];
  visible?: boolean;
}) {
  const map = useMap();

  React.useEffect(() => {
    if (!visible || !points?.length) return;

    const latlngs = points.map((p) => [p.lat, p.lon, p.weight ?? 0.6]) as [number, number, number][];
    const heat = (L as any)
      .heatLayer(latlngs, {
        radius: 25,
        blur: 20,
        maxZoom: 17,
        minOpacity: 0.5,
      })
      .addTo(map);

    return () => {
      map.removeLayer(heat);
    };
  }, [map, points, visible]);

  return null;
}

/* =========================
 * KPI computation (pure function)
 * =======================*/
function computeKPIs(series: TsPoint[], events: EventItem[]): KPIs {
  const avgSpeed =
    series.reduce((s, d) => s + (Number.isFinite(d.speed) ? d.speed : 0), 0) /
    Math.max(1, series.length);
  const maxSpeed = series.reduce(
    (m, d) => Math.max(m, Number.isFinite(d.speed) ? d.speed : m),
    Number.NEGATIVE_INFINITY
  );
  const counts = events.reduce<Record<string, number>>((acc, e) => {
    acc[e.type] = (acc[e.type] || 0) + 1;
    return acc;
  }, {});
  return {
    avgSpeed: Number.isFinite(avgSpeed) ? avgSpeed.toFixed(1) : "0.0",
    maxSpeed: Number.isFinite(maxSpeed) ? maxSpeed.toFixed(1) : "0.0",
    eventsTotal: events.length,
    braking: counts["Sudden braking"] || 0,
    surfaceIssues: (counts["Pothole"] || 0) + (counts["Uneven manhole"] || 0),
  };
}

/* =========================
 * Map fly animation + open Popup
 * =======================*/
let isFlying = false;
function flyToMarkerOpenPopup(marker?: L.Marker, opts?: { minZoom?: number; duration?: number }) {
  if (!marker) return;
  // @ts-expect-error Leaflet internal property
  const map: L.Map | undefined = marker._map;
  if (!map) return;

  const target = marker.getLatLng();
  const currentCenter = map.getCenter();
  const distance = currentCenter.distanceTo(target);

  if (distance < 1) {
    marker.openPopup();
    return;
  }
  if (isFlying) return;
  isFlying = true;

  const zoom = Math.max(map.getZoom(), opts?.minZoom ?? 15);
  const duration = opts?.duration ?? Math.min(0.5, Math.max(0.15, distance / 500));

  marker.closePopup();
  map.flyTo(target, zoom, { duration, easeLinearity: 0.15 });

  const handleMoveEnd = () => {
    marker.openPopup();
    isFlying = false;
    map.off("moveend", handleMoveEnd);
  };
  map.on("moveend", handleMoveEnd);
}

/* =========================
 * Main component
 * =======================*/
export default function UrbanSensingDashboard() {
  // ---------- state ----------
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<string>("");
  const [timeSeries, setTimeSeries] = useState<any>({});

  const [frames, setFrames] = useState<FrameJSON[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [cameras, setCameras] = useState<CameraThumb[]>([]);

  // Added
  const [timeRange, setTimeRange] = useState<string>("last_24h"); // last_30m | last_24h | last_7d
  const [sceneStartISO, setSceneStartISO] = useState<string>(""); // from scene_info, used for composing full event time

  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null);
  const [currentSeries, setCurrentSeries] = useState<TsPoint[]>([]);

  const [currentTime, setCurrentTime] = useState<string>("");
  const [showEvidence, setShowEvidence] = useState(false);

  const [showGPS, setShowGPS] = useState(true);
  const [showIMU, setShowIMU] = useState(true);
  const [showLiDAR, setShowLiDAR] = useState(true);
  const [showCamera, setShowCamera] = useState(true);
  const [query, setQuery] = useState("");
  const [showHeatmap, setShowHeatmap] = useState(false);

  const markerRefs = useRef<Record<string, L.Marker>>({});
  const [summary, setSummary] = useState<any>({});
  const [heatmap, setHeatmap] = useState<{ points: any[] }>({ points: [] });

  // Load index.json and default to the first scene
  // – ${new Date(s.start_time).toLocaleString()}
  useEffect(() => {
    (async () => {
      const idx = await fetchJSON<IndexJSON>("/data/index.json");
      const runList: Run[] = idx.scenes.map((s) => ({
        id: s.scene_id,
        label: `${s.area}`,
        start: s.start_time,
        durationMin: (new Date(s.end_time).getTime() - new Date(s.start_time).getTime()) / 60000,
        operator: s.operator ?? "DataTeam",
      }));
      setRuns(runList);
      if (runList[0]) setRunId(runList[0].id);
    })().catch(console.error);
  }, []);

  // Load Level2 data when runId changes
  useEffect(() => {
    if (!runId) return;
    (async () => {
      const { summary, events, heatmap, timeSeries, meta, sceneStartISO } = await loadSceneData(runId);
      setSummary(summary);
      setEvents(events);
      setHeatmap(heatmap.points ?? []);
      setTimeSeries(timeSeries);
      setSceneStartISO(sceneStartISO);
    })();
  }, [runId]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (runId.includes("JERSEY")) return [40.721, -74.045];
    if (runId.includes("BROOKLYN")) return [40.691, -73.985];
    return [40.741, -73.989]; // Manhattan
  }, [runId]);

  // ---------- derived data ----------
  const series = useMemo<TsPoint[]>(() => {
    if (!timeSeries?.signals) return [];
    return timeSeries.signals.map((p: any) => ({
      t: p.t.split("T")[1].slice(0, 8),
      speed: p.speed,
      accel: Math.sqrt((p.acc_x ?? 0) ** 2 + (p.acc_y ?? 0) ** 2),
    }));
  }, [timeSeries]);

  const currentRun =
    runs.find((r) => r.id === runId) ?? {
      id: "",
      label: "",
      start: "",
      durationMin: 0,
      operator: "",
    };

  const kpis = useMemo(() => {
    return {
      // ✅ KPI is SCENE-level only
      avgSpeed: summary.avg_speed?.toFixed?.(1) ?? "0.0",
      maxSpeed: summary.max_speed?.toFixed?.(1) ?? "0.0",
      eventsTotal: summary.event_total ?? events.length,

      // These are also scene-level aggregates
      braking: summary.event_count?.sudden_braking ?? 0,
      surfaceIssues:
        (summary.event_count?.pothole ?? 0) +
        (summary.event_count?.crack ?? 0) +
        (summary.event_count?.manhole ?? 0) +
        (summary.event_count?.lane_faded ?? 0) +
        (summary.event_count?.road_bump ?? 0),
    };
  }, [summary, events]);


  const filteredEvents = useMemo(() => {
    // ✅ 1) anchor = "last time in this scene" (from events/timeSeries/time_window)
    const anchorMs = getSceneAnchorMs({
      events: events.map((e) => ({ time: e.time_iso })), // must use ISO so Date.parse works
      time_series: timeSeries,
      time_window: { end_time: timeSeries?.signals?.[timeSeries.signals.length - 1]?.t ?? null },
    });

    // ✅ 2) cutoff by selected range
    let cutoffMs = -Infinity; // all
    if (timeRange === "last_24h") cutoffMs = anchorMs - 24 * 60 * 60 * 1000;
    if (timeRange === "last_7d") cutoffMs = anchorMs - 7 * 24 * 60 * 60 * 1000;

    // ✅ 3) filter ONLY using e.time_iso (do not reconstruct with baseDateStr)
    const withTimeFilter = events.filter((e) => {
      const tMs = e.time_iso ? Date.parse(e.time_iso) : NaN;
      if (!Number.isFinite(tMs)) return true; // if parse fails, do not accidentally filter it out
      return tMs >= cutoffMs && tMs <= anchorMs;
    });

    // ✅ 4) text filter (keep your logic)
    if (!query) return withTimeFilter;
    const q = query.toLowerCase();
    return withTimeFilter.filter((e) => e.type.toLowerCase().includes(q) || e.time.includes(query));
  }, [events, query, timeRange, timeSeries]);

  const currentIndex = useMemo(
    () => events.findIndex((ev) => ev.time === currentTime),
    [events, currentTime]
  );

  // ---------- actions (single entry) ----------
  const selectEvent = useCallback(
    (e: EventItem, opts?: { openEvidence?: boolean; scrollList?: boolean; flyMap?: boolean }) => {
      setSelectedEvent(e);
      setCurrentTime(e.time);

      // ✅ If event has local_series, switch chart to event mode
      if (e.local_series?.signals?.length) {
        const local = e.local_series.signals.map((s: any) => ({
          dt: Number(s.dt), // ✅ number
          speed: s.speed,
          accel: Math.sqrt((s.acc_x ?? 0) ** 2 + (s.acc_y ?? 0) ** 2),
        }));
        setCurrentSeries(local as any);
      } else {
        setCurrentSeries([]); // no data => clear
      }

      if (opts?.openEvidence) setShowEvidence(true);
      else setShowEvidence(false);

      if (opts?.scrollList !== false) scrollRowIntoView(e.time);
      if (opts?.flyMap !== false) {
        const marker = markerRefs.current[e.time];
        flyToMarkerOpenPopup(marker);
      }
    },
    []
  );

  // ---------- render ----------
  return (
    <div className="min-h-screen w-full bg-gray-50">
      {/* Top bar */}
      <header className="sticky top-0 z-20 w-full border-b bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <Layers className="h-6 w-6" />
            <h1 className="text-xl font-semibold">Urban Sensing Dashboard (Prototype)</h1>
            <Badge variant="secondary">MVP</Badge>
          </div>

          <div className="flex items-center gap-3">
            {/* Run/scene selector (still uses runId) */}
            <Select value={runId} onValueChange={setRunId}>
              <SelectTrigger className="w-[320px]">
                <SelectValue placeholder="Choose a run" />
              </SelectTrigger>
              <SelectContent>
                {runs.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* ⏱ Time range selector */}
            <Select value={timeRange} onValueChange={setTimeRange}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Time Range" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="last_24h">Last 24 hours</SelectItem>
                <SelectItem value="last_7d">Last 7 days</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>

            <Button variant="outline" className="gap-2">
              <Upload className="h-4 w-4" /> Import data
            </Button>
            <Button className="gap-2">
              <PlayCircle className="h-4 w-4" /> Replay
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] grid grid-cols-1 gap-4 p-4">
        {/* Map + event list */}
        <div className="xl:col-span-2 grid grid-cols-1 xl:grid-cols-[3.5fr_1fr] gap-4">
          {/* Map */}
          <Card className="border-blue-100 shadow-sm">
            <CardContent className="p-4 h-[820px] flex flex-col">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-medium text-sm text-gray-700">Route Map</h3>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">GPS</Badge>
                  <Button variant="outline" size="sm" onClick={() => setShowHeatmap(!showHeatmap)}>
                    {showHeatmap ? "Show Markers" : "Show Heatmap"}
                  </Button>
                </div>
              </div>

              <div className="flex-1 rounded-lg overflow-hidden">
                <MapContainer
                  center={mapCenter}
                  zoom={15}
                  scrollWheelZoom
                  style={{ height: "100%", width: "100%", borderRadius: "0.75rem", zIndex: 0 }}
                >
                  <TileLayer
                    url="https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}.png"
                    attribution='&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a> contributors'
                  />
                  <MapAutoResize />

                  {/* Toggle between heatmap and markers based on showHeatmap */}
                  {showHeatmap ? (
                    <HeatmapLayer
                      points={events.map((e) => ({
                        lat: e.lat,
                        lon: e.lon,
                        weight: e.score ?? 0.7,
                      }))}
                    />
                  ) : (
                    events.map((e, i) => {
                      const iconKey = normalizeIconKey(e.type);
                      // @ts-ignore
                      const eventIcon: L.Icon =
                        iconMap[iconKey] ||
                        iconMap["pothole"] ||
                        L.icon({
                          iconUrl: L.Icon.Default.imagePath + "/marker-icon.png",
                          iconSize: [25, 41],
                          iconAnchor: [12, 41],
                        });

                      return (
                        <Marker
                          key={`${e.time}-${i}`}
                          position={[e.lat, e.lon]}
                          icon={eventIcon}
                          ref={(ref) => {
                            if (ref) markerRefs.current[e.time] = ref;
                          }}
                          eventHandlers={{
                            click: () => selectEvent(e, { openEvidence: false }),
                          }}
                        >
                          <Popup>
                            <b>{shortType(e.type)}</b> <br /> {e.time}
                            <Button
                              variant="link"
                              className="mt-1 h-auto p-0 text-xs text-blue-600"
                              onClick={() => selectEvent(e, { openEvidence: true })}
                            >
                              View Evidence
                            </Button>
                          </Popup>
                        </Marker>
                      );
                    })
                  )}
                </MapContainer>
              </div>
            </CardContent>
          </Card>

          {/* Right-side event table */}
          <Card className="border-gray-100 shadow-sm h-[820px] flex flex-col overflow-hidden">
            {/* Title bar */}
            <div className="flex items-center justify-between px-4 py-2 border-b bg-white sticky top-0 z-20">
              <h3 className="font-medium text-sm text-gray-700">Detected Events</h3>
              <Badge>{filteredEvents.length}</Badge>
            </div>

            {/* Table header (fixed) */}
            <div className="border-b bg-gray-50 px-4 sticky top-[40px] z-10">
              <table className="min-w-full text-center">
                <thead>
                  <tr className="text-sm font-medium text-gray-500">
                    <th className="py-2">Time</th>
                    <th className="py-2">Type</th>
                    <th className="py-2">Category</th>
                    <th className="py-2">Severity</th>
                  </tr>
                </thead>
              </table>
            </div>

            {/* Scroll area: table body only */}
            <div className="flex-1 overflow-y-auto bg-white">
              <Table className="min-w-full border-collapse text-center">
                <TableBody>
                  {filteredEvents.map((e, i) => (
                    <TableRow
                      id={rowIdFromTime(e.time)}
                      key={`${e.time}-${i}`}
                      className={`cursor-pointer transition-colors text-center ${
                        selectedEvent?.time === e.time ? "bg-blue-50" : "hover:bg-gray-50"
                      }`}
                      onClick={() => selectEvent(e)}
                    >
                      <TableCell className="py-2">{e.time}</TableCell>
                      <TableCell className="py-2">{shortType(e.type)}</TableCell>
                      <TableCell className="py-2">
                        <Badge
                          variant="outline"
                          className={`px-2 py-0.5 text-xs font-medium rounded-md ${
                            e.category === "Surface"
                              ? "border-blue-400 text-blue-600 bg-blue-50"
                              : "border-orange-400 text-orange-600 bg-orange-50"
                          }`}
                        >
                          {e.category}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2">
                        <Badge
                          variant="outline"
                          className={`px-2 py-0.5 text-xs font-medium rounded-md ${
                            e.severity_level === "low"
                              ? "border-green-400 text-green-600 bg-green-50"
                              : e.severity_level === "medium"
                              ? "border-yellow-400 text-yellow-600 bg-yellow-50"
                              : "border-red-400 text-red-600 bg-red-50"
                          }`}
                        >
                          {e.severity_level.charAt(0).toUpperCase() + e.severity_level.slice(1)}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </div>

        {/* Bottom area: left sensors; right KPI/chart/tabs */}
        <div className="grid grid-cols-1 xl:grid-cols-[280px_1fr] gap-4">
          {/* 🕒 Timeline (SVG icon style) */}
          <Card className="shadow-sm border-gray-100 col-span-full bg-white">
            <CardContent className="p-4">
              <div className="mb-2 text-sm font-medium">Event Timeline</div>
              <div className="relative h-20 w-full">
                {/* Background line */}
                <div className="absolute top-1/2 left-[2.5%] w-[95%] h-[4px] bg-gray-200 rounded-full -translate-y-1/2 z-0" />
                {/* Progress line */}
                <div
                  className="absolute top-1/2 left-[2.5%] h-[4px] bg-blue-400 rounded-full transition-all duration-500 -translate-y-1/2 z-10"
                  style={{
                    width:
                      events.length > 1 && currentIndex >= 0
                        ? `${(currentIndex / (events.length - 1)) * 95}%`
                        : "0%",
                  }}
                />

                {/* Key points (SVG icons) */}
                {events.map((e, i) => {
                  const isPast = currentIndex >= 0 && i <= currentIndex;
                  const isActive = selectedEvent?.time === e.time;

                  const iconPath =
                    e.category === "Dynamic"
                      ? `/icons/dynamic/${normalizeIconKey(e.type)}.svg`
                      : `/icons/surface/${normalizeIconKey(e.type)}.svg`;

                  return (
                    <div
                      key={e.time ?? i}
                      className="group absolute -translate-y-1/2 cursor-pointer z-20"
                      style={{
                        top: "50%",
                        left: events.length > 1 ? `${(i / (events.length - 1)) * 95 + 2.5}%` : "50%",
                      }}
                      onClick={() => selectEvent(e)}
                    >
                      <div
                        className={`transition-all duration-300 flex items-center justify-center ${
                          isActive
                            ? "scale-125 ring-4 ring-blue-300/30 shadow-[0_0_10px_rgba(59,130,246,0.4)] rounded-full"
                            : isPast
                            ? "opacity-100"
                            : "opacity-70 group-hover:opacity-100"
                        }`}
                        style={{
                          width: isActive ? 36 : 28,
                          height: isActive ? 36 : 28,
                        }}
                      >
                        <img
                          src={iconPath}
                          alt={e.type}
                          className={`transition-transform duration-300 ${
                            isActive ? "scale-110" : "group-hover:scale-110"
                          }`}
                          style={{
                            width: isActive ? 22 : 18,
                            height: isActive ? 22 : 18,
                          }}
                        />
                      </div>

                      {/* Hover tooltip */}
                      <div className="absolute -top-10 left-1/2 -translate-x-1/2 hidden group-hover:flex flex-col items-center pointer-events-none">
                        <div className="rounded-md bg-gray-800 text-white text-[10px] px-2 py-1 whitespace-nowrap shadow-md">
                          {e.type} · {e.time}
                        </div>
                        <div className="w-2 h-2 bg-gray-800 rotate-45 mt-[2px]" />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Timeline ticks */}
              <div className="mt-2 flex justify-between text-xs text-gray-500">
                <span>{series[0]?.t}</span>
                <span>{series[series.length - 1]?.t}</span>
              </div>
            </CardContent>
          </Card>

          {/* Sensors */}
          <Card className="h-full border-gray-100 shadow-sm">
            <CardContent className="space-y-4 p-4">
              <h2 className="text-sm font-medium uppercase tracking-wide text-gray-500">Sensors</h2>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4" />
                    <span>GPS</span>
                  </div>
                  <Switch checked={showGPS} onCheckedChange={setShowGPS} />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4" />
                    <span>IMU</span>
                  </div>
                  <Switch checked={showIMU} onCheckedChange={setShowIMU} />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Gauge className="h-4 w-4" />
                    <span>LiDAR</span>
                  </div>
                  <Switch checked={showLiDAR} onCheckedChange={setShowLiDAR} />
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Camera className="h-4 w-4" />
                    <span>Camera</span>
                  </div>
                  <Switch checked={showCamera} onCheckedChange={setShowCamera} />
                </div>
              </div>

              <div className="pt-2">
                <h2 className="mb-2 text-sm font-medium uppercase tracking-wide text-gray-500">Filter</h2>
                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4" />
                  <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search events…" />
                </div>
              </div>

              <div className="pt-2 text-sm text-gray-500">
                <p>
                  <Clock className="mr-1 inline h-4 w-4" /> Start:{" "}
                  {new Date(currentRun.start).toLocaleString()}
                </p>
                <p>Duration: {currentRun.durationMin} min</p>
                <p>Operator: {currentRun.operator}</p>
              </div>
            </CardContent>
          </Card>

          {/* Right column */}
          <div className="space-y-4">
            {/* KPI */}
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-gray-500">Avg Speed</div>
                  <div className="text-2xl font-semibold">{kpis.avgSpeed} km/h</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-gray-500">Max Speed</div>
                  <div className="text-2xl font-semibold">{kpis.maxSpeed} km/h</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-gray-500">Events</div>
                  <div className="text-2xl font-semibold">{kpis.eventsTotal}</div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <div className="text-xs text-gray-500">Surface Issues</div>
                  <div className="text-2xl font-semibold">{kpis.surfaceIssues}</div>
                </CardContent>
              </Card>
            </div>

            {/* Line chart */}
            <Card>
              <CardContent className="p-4">
                <div className="mb-2 text-sm font-medium">Speed & IMU (1 Hz)</div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {currentSeries.length ? (
                      // ✅ Event mode (relative timeline)
                      <LineChart data={currentSeries} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis
                          dataKey="dt"
                          type="number"
                          domain={[-5, 5]}
                          tickCount={11}
                          tickFormatter={(v) => `${v >= 0 ? "+" : ""}${v}s`}
                        />
                        <Tooltip labelFormatter={(v) => `${v >= 0 ? "+" : ""}${v}s`} />

                        <YAxis yAxisId="left" />
                        <YAxis yAxisId="right" orientation="right" />
                        <Tooltip labelFormatter={(v) => `${v >= 0 ? "+" : ""}${v}s`} />
                        {showGPS && <Line yAxisId="left" type="monotone" dataKey="speed" dot={false} />}
                        {showIMU && <Line yAxisId="right" type="monotone" dataKey="accel" dot={false} />}
                      </LineChart>
                    ) : (
                      // ✅ Global mode (full-scene curve)
                      <LineChart data={series} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis
                          dataKey="t"
                          tick={{ fontSize: 10 }}
                          interval={Math.max(0, Math.floor(series.length / 8))}
                        />
                        <YAxis yAxisId="left" />
                        <YAxis yAxisId="right" orientation="right" />
                        <Tooltip />
                        {showGPS && <Line yAxisId="left" type="monotone" dataKey="speed" dot={false} />}
                        {showIMU && <Line yAxisId="right" type="monotone" dataKey="accel" dot={false} />}
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>

            {/* Tabs */}
            <Card>
              <CardContent className="p-4">
                <Tabs defaultValue="camera">
                  <TabsList>
                    <TabsTrigger value="camera">Camera</TabsTrigger>
                    <TabsTrigger value="lidar">LiDAR</TabsTrigger>
                    <TabsTrigger value="sync">Sync Debug</TabsTrigger>
                  </TabsList>

                  <TabsContent value="camera" className="pt-4">
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                      {showCamera &&
                        cameras.map((c) => (
                          <div key={c.t} className="overflow-hidden rounded-xl border">
                            <img src={c.url} alt={c.t} className="h-40 w-full object-cover" />
                            <div className="border-t p-2 text-xs text-gray-600">{c.t}</div>
                          </div>
                        ))}
                    </div>
                  </TabsContent>

                  <TabsContent value="lidar" className="pt-4">
                    <div className="h-64 rounded-xl border border-dashed flex items-center justify-center text-sm text-gray-400">
                      LiDAR viewer placeholder (insert pcl.js / potree / deck.gl)
                    </div>
                    <p className="mt-2 text-xs text-gray-500">
                      Next: load .pcap/.pcapng with calibration; show ground removal & ROI toggle.
                    </p>
                  </TabsContent>

                  <TabsContent value="sync" className="pt-4">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <Card>
                        <CardContent className="p-3">
                          <div className="text-sm font-medium">Clock Offsets (mock)</div>
                          <div className="h-40">
                            <ResponsiveContainer width="100%" height="100%">
                              <AreaChart
                                data={series.map((d, i) => ({ t: d.t, offset: Math.sin(i / 10) * 20 }))}
                              >
                                <CartesianGrid strokeDasharray="3 3" />
                                <XAxis dataKey="t" hide />
                                <YAxis />
                                <Tooltip />
                                <Area type="monotone" dataKey="offset" />
                              </AreaChart>
                            </ResponsiveContainer>
                          </div>
                        </CardContent>
                      </Card>

                      <Card>
                        <CardContent className="p-3">
                          <div className="text-sm font-medium">Timestamp Gaps (mock)</div>
                          <div className="h-40">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart
                                data={series.map((_, i) => ({
                                  idx: i,
                                  gap: Math.max(0, (i % 17 === 0 ? 90 : 20) - 20),
                                }))}
                              >
                                <CartesianGrid strokeDasharray="3 3" />
                                <XAxis dataKey="idx" hide />
                                <YAxis />
                                <Tooltip />
                                <Bar dataKey="gap" />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      {/* Evidence modal */}
      {selectedEvent && showEvidence && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="w-[720px] rounded-2xl bg-white p-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold">{selectedEvent.type}</h3>
                <p className="text-sm text-gray-500">
                  {selectedEvent.time} · ({selectedEvent.lat.toFixed(4)}, {selectedEvent.lon.toFixed(4)})
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setShowEvidence(false)}>
                ✕
              </Button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="overflow-hidden rounded-lg border">
                <img
                  src={`https://picsum.photos/seed/evidence_${normalizeIconKey(selectedEvent.type)}/640/360`}
                  alt="Camera evidence"
                  className="h-48 w-full object-cover"
                />
                <div className="border-t p-2 text-xs text-gray-600">Camera Frame</div>
              </div>

              <div className="overflow-hidden rounded-lg border">
                <img
                  src={`https://picsum.photos/seed/lidar_${normalizeIconKey(selectedEvent.type)}/640/360`}
                  alt="LiDAR evidence"
                  className="h-48 w-full object-cover"
                />
                <div className="border-t p-2 text-xs text-gray-600">LiDAR Slice</div>
              </div>
            </div>

            <p className="mt-3 text-xs text-gray-500">
              Score: {selectedEvent.score.toFixed(2)} · Source: synchronized IMU/GPS trigger
            </p>
          </div>
        </div>
      )}

      <footer className="mx-auto max-w-7xl px-4 py-6 text-xs text-gray-500">
        <p>Design by Haotian~</p>
      </footer>
    </div>
  );
}
