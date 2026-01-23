# Urban Sensing Dashboard

Urban Sensing Dashboard is a web-based visualization system for **multi-modal urban sensing data**, including GPS, IMU, LiDAR, and Camera signals.  
The system is designed to support **road anomaly detection, event inspection, and spatio-temporal exploration** over structured driving scenes.

This repository currently hosts a **fully functional frontend MVP**, together with a set of **structured Level-2 sample scenes** for demonstration, development, and future system integration.

---

## 1. System Overview

The system follows a layered and extensible design:

### Data Layer
- Scene-based organization of driving data
- Structured synchronization of GPS, IMU, frame-level data, and detected events
- Clear temporal and spatial boundaries for each scene (Level-2 format)

### Frontend Layer (This Repository)
- React + TypeScript web dashboard
- Supports:
  - Map-based event visualization
  - Timeline-based navigation
  - Event table and evidence inspection
  - KPI computation and sensor signal analysis

### Backend Layer (Planned)
- API-based data access
- Database-backed storage for large-scale deployment
- Integration with real-time or near-real-time data sources

---

## 2. Repository Structure

```text
Urban-Sensing-dashboard/
├── src/                    # Frontend source code (React + TypeScript)
│   ├── App.tsx              # Main dashboard logic
│   ├── iconMap.ts           # Event-type to icon mapping
│   ├── components/ui/       # UI components (shadcn)
│   └── lib/                 # Shared utilities
│
├── public/
│   ├── data/                # Level-2 sample scene data
│   │   ├── SCENE_xxx/       # Individual driving scenes
│   │   ├── index.json       # Scene index (entry point)
│   │   └── header.json      # Dataset-level metadata
│   └── icons/               # Event icons (SVG)
│
├── scripts/                 # Data preprocessing / generation scripts
├── build_template_dataset.py
│
├── package.json             # Frontend dependencies
├── vite.config.ts           # Build configuration (Vite)
├── tailwind.config.js       # Styling system
└── README.md
```

---

## 3. Data Format: Level-2 Scene Schema

In the Urban Sensing Dashboard, each driving segment is modeled as a **Level-2 Scene**, which serves as the core data unit consumed by the frontend.  
A scene represents a continuous driving interval with clear temporal and spatial boundaries, and is designed so that the entire dashboard view can be rendered by loading a single entry file: `scene_info.json`.

At the current development stage, the frontend is intentionally designed to depend on **scene-level structured metadata**, rather than raw sensor files. This allows the system to remain lightweight, demo-friendly, and easily extensible to API- or database-backed backends in the future.

---

### 3.1 Scene Directory Layout

Each scene is stored under the following path:

```text
public/data/SCENE_<scene_id>/
SCENE_xxx/
├── scene_info.json          # Core scene metadata (Level-2, required)
├── frames/                  # Frame-level data (optional)
├── gps/                     # GPS data (optional)
├── imu/                     # IMU data (optional)
├── annotations/             # Event annotations (optional)
├── events/                  # Event evidence (images, slices, etc.)
├── frames_index.json        # Frame index (optional)
└── annotations_index.json  # Annotation index (optional)
```



### 3.2 scene_info.json Overview

`scene_info.json` aggregates all information needed to render a scene in the dashboard, including:

- Scene-level metadata (location, time window)
- Summary statistics (KPIs)
- Spatial heatmap data
- Discrete detected events
- Continuous sensor time series

### 3.3 Summary (Scene-level Statistics)

The `summary` section provides **scene-level overview metrics** for quick inspection and comparison.  
It is typically used by the dashboard header to show high-level KPIs (e.g., number of events, speed statistics).

**Recommended fields:**
- `event_total`: total number of events in this scene
- `event_count`: counts grouped by event type
- `avg_speed`: average vehicle speed in this scene
- `max_speed`: maximum vehicle speed in this scene

```json
"summary": {
  "event_total": 6,
  "event_count": {
    "pothole": 3,
    "crack": 2,
    "manhole": 1
  },
  "avg_speed": 28.4,
  "max_speed": 41.2
}
```

### 3.4 Heatmap (Spatial Intensity Distribution)

The `heatmap` section describes the **scene-level spatial intensity distribution**, representing aggregated spatial patterns within a scene rather than individual detected events.

This data is rendered directly as a heat layer on the map and is **independent of the `events` list**.  
It is intended to capture overall spatial density, risk, or anomaly intensity inferred by upstream pipelines.

**Recommended fields:**
- `points`: an array of spatial points contributing to the heatmap
  - `lat`: latitude
  - `lon`: longitude
  - `weight`: intensity weight (normalized or relative)

```json
"heatmap": {
  "points": [
    { "lat": 40.7421, "lon": -73.9914, "weight": 0.8 },
    { "lat": 40.7424, "lon": -73.9911, "weight": 0.5 }
  ]
}
```
The frontend consumes this section directly for heatmap rendering and does not derive heatmap values from individual events at runtime.


### 3.5 Events (Discrete Events)

The `events` section represents **discrete detected phenomena** within a scene, such as potholes, cracks, or speed bumps.  
Each event corresponds to a specific time and location and serves as the primary unit for map markers, tables, and evidence inspection in the dashboard.

Events are **independent records**, but are expected to be temporally and spatially aligned with the scene’s time window and sensor data.

**Recommended fields:**
- `id`: unique identifier of the event within the scene
- `type`: semantic event type (e.g., `pothole`, `crack`)
- `category`: high-level category (e.g., `surface`, `dynamic`)
- `severity`: relative severity level (application-defined)
- `confidence`: detection confidence score
- `time`: event timestamp (ISO-8601, UTC)
- `position`: geographic location of the event
- `evidence`: optional paths to visual or sensor evidence

```json
"events": [
  {
    "id": "evt_001",
    "type": "pothole",
    "category": "surface",
    "severity": 3,
    "confidence": 0.91,
    "time": "2025-09-24T15:12:23Z",
    "position": {
      "lat": 40.7423,
      "lon": -73.9912
    },
    "evidence": {
      "camera_img": "frames/000023.jpg",
      "lidar_img": "lidar_slices/000023.png"
    }
  }
]
```
Each event is visualized consistently across the dashboard:

- as a marker on the map  
- as a row in the event table  
- as an optional evidence viewer entry  

**Event IDs must be unique within a single scene.**


### 3.6 Time Series (Continuous Signals)

The `time_series` section stores **continuous sensor signals** associated with a scene, such as IMU readings, vehicle speed, or other time-varying measurements.

These signals provide temporal context for events and support timeline-based inspection and correlation analysis in the dashboard.

**Recommended fields:**
- `signals`: an array of sensor signals
  - `name`: signal name (e.g., `speed`, `acc_x`)
  - `unit`: physical unit of the signal
  - `values`: ordered time-value pairs
    - `t`: timestamp (ISO-8601, UTC)
    - `v`: signal value at time `t`

```json
"time_series": {
  "signals": [
    {
      "name": "speed",
      "unit": "km/h",
      "values": [
        { "t": "2025-09-24T15:12:01Z", "v": 26.1 },
        { "t": "2025-09-24T15:12:02Z", "v": 27.3 }
      ]
    }
  ]
}
```
All timestamps in `time_series` must:

- follow ISO-8601 format  
- be normalized to UTC (Z)  
- remain consistent with the scene’s `time_window`


---



## 4. Frontend Architecture (TSX)

The frontend is implemented using **React + TypeScript** with a single-page dashboard architecture.

### Key responsibilities of `App.tsx`

- Scene loading and switching
- Time range filtering
- Map rendering (Leaflet)
- Event table, timeline, and map synchronization
- KPI computation
- Modal-based event evidence viewer

### Visualization stack

- **Leaflet** for map-based visualization
- **Recharts** for time-series plots
- **Tailwind CSS + shadcn/ui** for UI components

User interactions are event-driven:
- Clicking a map marker, table row, or timeline node highlights the same event across all views.

---

## 5. Time Semantics (Critical Design Decision)

⚠️ **Important:**  
This dashboard uses **scene-relative time**, not wall-clock time.

### Interpretation of UI time filters

UI options such as:
- `Last 24 hours`
- `Last 7 days`

are interpreted as:

> “The last 24 hours / 7 days **relative to the end time of the current scene**”

---

### Rationale

- Demo and sample data are static and should not become outdated.
- Using real system time (`Date.now`) would cause events to disappear over time.
- Scene-relative time ensures:
  - Stable demos
  - Consistent semantics with future real-time systems

---

### Implementation Logic

The time anchor is derived in the following priority order:

1. Latest event timestamp in the scene
2. Latest timestamp in sensor time series
3. `scene_info.time_window.end_time`

All time filtering is performed relative to this anchor.

---

## 6. Local Development

### Install dependencies
```bash
npm install
```

### Run development server
```bash
npm run dev
```

Then open:
```text
http://localhost:5173
```

---

## 7. Current Status

- ✅ Fully functional frontend MVP
- ✅ Defined Level-2 scene schema
- ✅ Interactive map, timeline, and event inspection
- ⏳ Backend API integration (planned)
- ⏳ Database-backed storage and scalability (planned)

---

## 8. Roadmap

- Backend API design and integration
- Database-backed scene management
- LiDAR point cloud visualization
- Advanced event analytics and filtering
- Multi-city and multi-source data expansion

---

## Notes

This repository currently focuses on **frontend system design and data schema definition**.  
The existing implementation is intended to serve as a stable foundation for future backend integration and large-scale deployment.
