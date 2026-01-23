import L from "leaflet";

export const iconMap: Record<string, L.Icon> = {
  // ---- Surface anomalies (蓝色系) ----
  pothole: L.icon({
    iconUrl: "/icons/surface/pothole.svg",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  }),
  crack: L.icon({
    iconUrl: "/icons/surface/crack.svg",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  }),
  road_bump: L.icon({
    iconUrl: "/icons/surface/road_bump.svg",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  }),
  lane_faded: L.icon({
    iconUrl: "/icons/surface/lane_faded.svg",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  }),
  manhole: L.icon({
    iconUrl: "/icons/surface/manhole.svg",
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
  }),

  // ---- Dynamic anomalies (红橙系) ----
  sudden_braking: L.icon({
    iconUrl: "/icons/dynamic/sudden_braking.svg",
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  }),
  gps_drift: L.icon({
    iconUrl: "/icons/dynamic/gps_drift.svg",
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  }),
  vibration_spike: L.icon({
    iconUrl: "/icons/dynamic/vibration_spike.svg",
    iconSize: [30, 30],
    iconAnchor: [15, 30],
    popupAnchor: [0, -28],
  }),

  // ---- 兜底默认 ----
  default: L.icon({
    iconUrl: L.Icon.Default.imagePath + "/marker-icon.png",
    iconSize: [25, 41],
    iconAnchor: [12, 41],
  }),
};
