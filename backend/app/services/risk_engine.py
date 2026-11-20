import math
from typing import Any, Dict, List, Optional


def classify_risk(score: Optional[float]) -> str:
    if score is None or math.isnan(score):
        return "Unknown"
    if score < 22:
        return "Low"
    if score < 40:
        return "Moderate"
    if score < 58:
        return "Elevated"
    if score < 76:
        return "High"
    return "Very high"


def compute_rainfall_score(
    rain_24h: Optional[float],
    rain_72h: Optional[float],
    rain_1h_peak: Optional[float],
) -> Optional[int]:
    if rain_24h is None:
        return None
    r24 = max(0.0, float(rain_24h))
    r72 = max(0.0, float(rain_72h)) if rain_72h is not None else r24
    r1 = max(0.0, float(rain_1h_peak)) if rain_1h_peak is not None else r24 / 12.0

    s24 = min(100.0, (r24 / 80.0) * 85.0 + (12.0 if r24 >= 12.6 else 0.0))
    s72 = min(100.0, (r72 / 150.0) * 85.0 + (12.0 if r72 >= 42.4 else 0.0))
    s1 = min(100.0, (r1 / 20.0) * 90.0)
    return round(min(100.0, 0.45 * s24 + 0.35 * s72 + 0.20 * s1))


def assess_segment_risk(
    susceptibility_score: float,
    disruption_score: float,
    vulnerability_score: float,
    rain_24h: Optional[float],
    rain_72h: Optional[float],
    rain_1h_peak: Optional[float],
    departure_hour: int = 8,
    hard_closed: bool = False,
) -> Dict[str, Any]:
    if hard_closed:
        return {
            "rainfall_score": compute_rainfall_score(rain_24h, rain_72h, rain_1h_peak),
            "overall_score": 100,
            "risk_level": "Very high",
            "hard_closed": True,
        }

    rain_score = compute_rainfall_score(rain_24h, rain_72h, rain_1h_peak)
    if rain_score is None:
        return {
            "rainfall_score": None,
            "overall_score": None,
            "risk_level": "Unknown",
            "hard_closed": False,
        }

    night_mod = 5.0 if (departure_hour >= 20 or departure_hour < 5) else 0.0
    score = round(
        min(
            100.0,
            0.35 * susceptibility_score
            + 0.30 * rain_score
            + 0.20 * disruption_score
            + 0.15 * vulnerability_score
            + night_mod,
        )
    )
    return {
        "rainfall_score": rain_score,
        "overall_score": score,
        "risk_level": classify_risk(score),
        "hard_closed": False,
    }


def check_route_restrictions(
    route_id: str,
    vehicle_type: str,
    closed_segment_ids: List[str],
    route_segment_ids: List[str],
) -> Dict[str, Any]:
    reasons: List[str] = []
    hard_closed = any(sid in closed_segment_ids for sid in route_segment_ids)
    if hard_closed:
        reasons.append("Confirmed or simulated road segment closure active; route unavailable.")

    heavy_allowed = True
    if vehicle_type == "heavy_vehicle" and route_id in (
        "RT-ALT-KIMADI",
        "RT-CAND-SAHASTRADHARA",
    ):
        heavy_allowed = False
        reasons.append(f"Heavy vehicles restricted on {route_id}.")

    if route_id == "RT-CAND-SAHASTRADHARA":
        reasons.append("Unverified candidate; Maldevta–Suwakholi link is 80% unmetalled.")

    return {
        "hard_restricted": hard_closed or not heavy_allowed or route_id == "RT-CAND-SAHASTRADHARA",
        "is_available": not hard_closed and heavy_allowed and route_id != "RT-CAND-SAHASTRADHARA",
        "restriction_reasons": reasons,
    }
