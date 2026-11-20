import time
from typing import Any, Dict, List
import httpx

CORRIDOR_NODES: List[Dict[str, Any]] = [
    {
        "node_id": "CORR_LOWER_SHIVMANDIR",
        "label": "Lower Corridor (Shiv Mandir / Kuthal Gate)",
        "latitude": 30.4124,
        "longitude": 78.0805,
        "elevation_label": "~980–1,250 m",
    },
    {
        "node_id": "CORR_MID_GALOGI",
        "label": "Mid Corridor (Kolukhet / Galogi Slide Zone)",
        "latitude": 30.4225,
        "longitude": 78.0724,
        "elevation_label": "~1,420–1,650 m",
    },
    {
        "node_id": "CORR_UPPER_JPBEND",
        "label": "Upper Corridor (JP Bend / Mussoorie Ridge)",
        "latitude": 30.4491,
        "longitude": 78.0821,
        "elevation_label": "~1,850–2,020 m",
    },
]

_CACHE: Dict[str, Any] = {"expires_at": 0.0, "bundle": None}


async def fetch_corridor_weather(ttl_seconds: int = 900, force_refresh: bool = False) -> Dict[str, Any]:
    now = time.time()
    if not force_refresh and _CACHE["bundle"] is not None and now < _CACHE["expires_at"]:
        return _CACHE["bundle"]

    nodes_out: Dict[str, Any] = {}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            for node in CORRIDOR_NODES:
                resp = await client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    params={
                        "latitude": node["latitude"],
                        "longitude": node["longitude"],
                        "hourly": "temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m",
                        "daily": "weather_code,precipitation_sum,precipitation_hours,temperature_2m_max,temperature_2m_min,wind_speed_10m_max",
                        "timezone": "Asia/Kolkata",
                        "forecast_days": 14,
                        "past_days": 3,
                    },
                )
                resp.raise_for_status()
                payload = resp.json()
                nodes_out[node["node_id"]] = {**node, **payload}

        mid_dates = nodes_out["CORR_MID_GALOGI"].get("daily", {}).get("time", [])
        bundle = {
            "status": "ok",
            "source": "Open-Meteo Forecast API (Asia/Kolkata)",
            "forecast_horizon_start": mid_dates[0] if mid_dates else None,
            "forecast_horizon_end": mid_dates[-1] if mid_dates else None,
            "nodes": nodes_out,
        }
        _CACHE["bundle"] = bundle
        _CACHE["expires_at"] = now + ttl_seconds
        return bundle
    except Exception as exc:
        return {
            "status": "unavailable",
            "source": "Open-Meteo Forecast API",
            "error_message": str(exc),
            "forecast_horizon_start": None,
            "forecast_horizon_end": None,
            "nodes": {},
        }
