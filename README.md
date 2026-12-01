# PahaadSafe — Mountain Travel Intelligence Platform

**PahaadSafe** is an academic and research-oriented geospatial decision-support platform for assessing relative landslide and weather-related travel risk along the **Dehradun–Mussoorie corridor (Uttarakhand, India)**.

> **Disclaimer:** PahaadSafe is a research prototype and decision-support tool. It is **not** an officially certified road safety or emergency warning system, is not a substitute for IMD / Uttarakhand PWD / SDRF advisories, and never guarantees that any mountain road is safe.

---

## Repository Structure

```text
.
├── data/                               # Original curated datasets & documentation (unchanged)
│   ├── historical_landslide_events.csv # 34 documented events (2023–2026)
│   ├── historical_road_closures.csv    # 33 documented road closures
│   ├── geographical_coordinates.csv    # 21 verified / segment-linked corridor locations
│   ├── road_segments.csv               # 12 corridor & alternate route segments
│   ├── alternative_routes_geometry.geojson # 5 OSRM/OSM LineString geometries
│   ├── historical_rainfall_event_windows.csv # 232 multi-source event/control rows (58 records)
│   ├── historical_rainfall_hourly_corridor.csv # 10,948 hourly + IMD daily monsoon observations
│   ├── alternative_route_source_inventory.csv
│   ├── rainfall_data_source_inventory.csv
│   └── data_quality_report.md
├── src/                                # React + TypeScript + Tailwind + Leaflet + Recharts frontend
│   ├── components/                     # Reusable CorridorMap (Leaflet), RiskLabel
│   ├── features/                       # All 9 functional views (Overview, Planner, Map, Explorer, etc.)
│   ├── lib/                            # API client, risk styles, jsPDF travel assessment exporter
│   ├── server/                         # Express/Node runtime dataStore, riskEngine, mlEvaluator, weatherService
│   └── types/                          # Shared TypeScript interfaces
├── backend/                            # Python FastAPI backend (deployable on Render)
│   ├── app/
│   │   ├── main.py                     # FastAPI REST endpoints & CORS
│   │   ├── schemas/models.py           # Pydantic validation models
│   │   └── services/                   # Pandas/GeoJSON loader, Open-Meteo httpx client, risk engine
│   ├── tests/test_api_and_risk.py      # Pytest unit & API test suite
│   ├── requirements.txt
│   └── .env.example
├── ml/
│   └── train_and_evaluate.py           # Scikit-learn LOYO-CV Random Forest & Logistic Regression pipeline
├── tests/riskEngine.test.ts            # Node/tsx test suite (data, missing data, closures, ML CV)
├── tests/weatherRetry.test.ts          # Open-Meteo 429 retry/batching + API client cold-start retry tests
├── server.ts                           # Integrated Express + Vite full-stack server (port 3000)
├── render.yaml                         # Render deployment specification (Node/Express server.ts)
├── vercel.json                         # Vercel deployment specification
└── frontend/.env.example               # Frontend VITE_API_BASE_URL config
```

---

## Methodology & Data Integrity

1. **4-Factor Transparent Weighted Risk Index:**
   - **Landslide Susceptibility (35%)**: Log-scaled event density per km from 34 verified corridor events (`SEG-SH01-04` accounts for 20 of 34 events).
   - **Forecast Rainfall Exposure (30%)**: Live Open-Meteo 24h accumulation (45%), 72h rolling antecedent total (35%), and peak 1h intensity (20%), calibrated against empirical ECMWF IFS 9 km corridor events.
   - **Historical Road Disruption (20%)**: Closure frequency and full-closure incidence across 33 documented shutdowns.
   - **Road Vulnerability (15%)**: Documented PWD / OSM geometric conditions (single-lane SH-79 Kimadi without crash barriers, unmetalled Maldevta–Suwakholi track, Shiv Mandir Bailey bridge, Galogi subsidence).
2. **Hard Restriction Rules:** Confirmed or simulated road closures mark a route **Unavailable** immediately rather than averaging into a low score. Heavy vehicles are automatically restricted on `RT-ALT-KIMADI` and `RT-CAND-SAHASTRADHARA`.
3. **Missing Data & Forecast Horizon Honesty:** Dates outside Open-Meteo's 14-day forecast horizon or during API failures are classified **Unknown** (`rain_score = null`). `LOC-005` (no pinpoint coordinates) and 17 closures with unverified durations remain `null`.
4. **Experimental ML Baseline:** Evaluated using **Leave-One-Year-Out Cross-Validation (2023–2026)** on `n=58` ECMWF IFS 9 km corridor-days (34 events vs. 13 high-rain non-event controls + 11 baseline monsoon controls), strictly excluding post-event leaking columns.

---

## Running Locally

### Option A: Integrated Full-Stack Server (Node + Express + Vite on Port 3000)
```bash
npm install
npm test          # Runs 7 data, risk, missing-data, and ML LOYO-CV tests
npm run build     # Verifies production Vite bundle
npm run dev       # Starts Express + Vite on http://localhost:3000
```

### Option B: Standalone Python FastAPI Backend + ML Pipeline
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
python ml/train_and_evaluate.py
pytest backend/tests/test_api_and_risk.py
uvicorn backend.app.main:app --reload --port 8000
```

---

## Deployment Instructions

### 1. Deploy Backend on Render
1. Connect this GitHub repository to **Render** (`New -> Blueprint` or `New -> Web Service`).
2. For the Node.js Express backend (`server.ts`), set Build Command to `npm install && npm run build` (or `npm install`) and Start Command to `npm start` (`NODE_ENV=production tsx server.ts`). `render.yaml` describes this Node service. The Python FastAPI port in `backend/` has only 5 endpoints and is not what the frontend calls.
3. `server.ts` allows `https://pahaad-safe.vercel.app` by default; optionally set `CORS_ORIGINS` in Render to add custom frontend origins (comma-separated).
4. Weather fallback: Open-Meteo can rate-limit (HTTP 429) Render's shared server IP. When that happens the frontend fetches the same Open-Meteo request from the visitor's browser and posts it to `POST /api/weather/relay`; the server validates it (3 corridor locations, matching coordinates, Asia/Kolkata timezone, covers today, physically plausible values) and labels it as relayed. If that also fails, risk stays `Unknown` as before.
5. Verify `/api/health` returns `200 OK` with `dataset_events: 34, dataset_closures: 33, dataset_segments: 12, dataset_routes: 5`.

### 2. Deploy Frontend on Vercel
1. Import this repository into **Vercel** (Framework Preset: `Vite`, detected via `vercel.json`).
2. Add environment variable `VITE_API_URL` pointing to your Render backend URL (e.g., `https://pahaadsafe-api.onrender.com`; `VITE_API_BASE_URL` is also supported as a fallback).
3. Redeploy with build cache cleared (so Vite inlines `VITE_API_URL` at build time) and verify live Open-Meteo weather intelligence, interactive Leaflet maps, and PDF assessment downloads.
