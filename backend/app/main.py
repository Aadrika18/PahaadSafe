import os
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from backend.app.schemas.models import PlanRequest, SimulationRequest
from backend.app.services.data_loader import load_repository_datasets
from backend.app.services.risk_engine import (
    assess_segment_risk,
    check_route_restrictions,
    classify_risk,
)
from backend.app.services.weather_client import fetch_corridor_weather

app = FastAPI(
    title="PahaadSafe Mountain Travel Intelligence API",
    version="1.0.0",
    description="Geospatial landslide & weather-related travel risk assessment backend for the Dehradun–Mussoorie corridor.",
)

cors_origins = [
    o.strip()
    for o in os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

DATASETS = load_repository_datasets()


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "PahaadSafe FastAPI",
        "events": int(len(DATASETS["events"])),
        "closures": int(len(DATASETS["closures"])),
        "segments": int(len(DATASETS["segments"])),
        "routes": int(len(DATASETS["geojson"]["features"])),
    }


@app.get("/api/overview")
def overview():
    ev = DATASETS["events"]
    cl = DATASETS["closures"]
    seg = DATASETS["segments"]
    top_seg = ev["road_segment_id"].value_counts().idxmax()
    return {
        "summary": {
            "total_landslide_events": int(len(ev)),
            "total_road_closures": int(len(cl)),
            "total_road_segments": int(len(seg)),
            "available_routes_count": int(len(DATASETS["geojson"]["features"])),
            "most_affected_segment": top_seg,
        }
    }


@app.get("/api/weather")
async def weather(refresh: bool = Query(default=False)):
    return await fetch_corridor_weather(force_refresh=refresh)


@app.post("/api/plan")
async def plan(req: PlanRequest):
    if req.origin_id == req.destination_id:
        raise HTTPException(status_code=400, detail="Origin and destination must differ.")
    weather_bundle = await fetch_corridor_weather()
    mid = weather_bundle.get("nodes", {}).get("CORR_MID_GALOGI", {})
    daily_times = mid.get("daily", {}).get("time", [])
    in_horizon = req.travel_date in daily_times
    rain_24 = None
    rain_72 = None
    if in_horizon:
        idx = daily_times.index(req.travel_date)
        p_sums = mid["daily"]["precipitation_sum"]
        rain_24 = float(p_sums[idx])
        rain_72 = float(sum(p_sums[max(0, idx - 2) : idx + 1]))

    dep_hour = int(req.departure_time.split(":")[0]) if ":" in req.departure_time else 8
    seg_res = assess_segment_risk(
        susceptibility_score=85.0,
        disruption_score=82.0,
        vulnerability_score=88.0,
        rain_24h=rain_24,
        rain_72h=rain_72,
        rain_1h_peak=None,
        departure_hour=dep_hour,
    )
    return {
        "request": req.model_dump(),
        "forecast_available": in_horizon,
        "peak_segment_assessment": seg_res,
        "risk_classification": classify_risk(seg_res["overall_score"]),
    }


@app.post("/api/simulate")
async def simulate(req: SimulationRequest):
    restrictions = check_route_restrictions(
        req.route_id,
        req.vehicle_type,
        req.closed_segment_ids,
        ["SEG-SH01-04"],
    )
    sim_rain_24 = round(req.rainfall_duration_hours * 2.4 * (1 + req.rainfall_increase_pct / 100.0), 1)
    sim_rain_72 = round(req.antecedent_rain_72h_mm + sim_rain_24, 1)
    res = assess_segment_risk(
        susceptibility_score=85.0,
        disruption_score=82.0,
        vulnerability_score=88.0,
        rain_24h=sim_rain_24,
        rain_72h=sim_rain_72,
        rain_1h_peak=sim_rain_24 / max(1.0, req.rainfall_duration_hours),
        departure_hour=req.departure_hour,
        hard_closed=restrictions["hard_restricted"],
    )
    return {
        "is_hypothetical": True,
        "restrictions": restrictions,
        "simulated_peak_segment": res,
    }
