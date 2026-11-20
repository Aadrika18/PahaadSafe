import json
import os
from pathlib import Path
from typing import Any, Dict, List
import pandas as pd

DEFAULT_DATA_DIR = Path(os.getenv("DATA_DIR", Path(__file__).resolve().parents[3] / "data"))


def _classify_event_category(event_type: str) -> str:
    t = str(event_type or "").lower()
    if any(k in t for k in ("bridge", "culvert", "retaining wall")):
        return "Structural / Bridge / Retaining Wall"
    if any(k in t for k in ("subsidence", "crack", "washout")):
        return "Road Subsidence / Washout"
    if "tree fall" in t:
        return "Tree Fall / Wind-Rain Blockage"
    if "boulder" in t:
        return "Rockfall / Boulder Fall"
    if any(k in t for k in ("debris", "mudslide", "slush")):
        return "Debris Flow / Mudslide"
    return "Hillside Landslide"


def load_repository_datasets(data_dir: Path = DEFAULT_DATA_DIR) -> Dict[str, Any]:
    events_df = pd.read_csv(data_dir / "historical_landslide_events.csv")
    closures_df = pd.read_csv(data_dir / "historical_road_closures.csv")
    coords_df = pd.read_csv(data_dir / "geographical_coordinates.csv")
    segments_df = pd.read_csv(data_dir / "road_segments.csv")
    rain_windows_df = pd.read_csv(data_dir / "historical_rainfall_event_windows.csv")
    hourly_df = pd.read_csv(data_dir / "historical_rainfall_hourly_corridor.csv")
    rain_inv_df = pd.read_csv(data_dir / "rainfall_data_source_inventory.csv")
    route_inv_df = pd.read_csv(data_dir / "alternative_route_source_inventory.csv")

    with open(data_dir / "alternative_routes_geometry.geojson", encoding="utf-8") as fp:
        geojson_data = json.load(fp)

    events_df["year"] = pd.to_datetime(events_df["event_date"]).dt.year
    events_df["month"] = pd.to_datetime(events_df["event_date"]).dt.month
    events_df["event_category"] = events_df["event_type"].apply(_classify_event_category)

    return {
        "events": events_df,
        "closures": closures_df,
        "coords": coords_df,
        "segments": segments_df,
        "rain_windows": rain_windows_df,
        "hourly": hourly_df,
        "rain_inventory": rain_inv_df,
        "route_inventory": route_inv_df,
        "geojson": geojson_data,
    }
