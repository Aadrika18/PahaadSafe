from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app.services.risk_engine import (
    assess_segment_risk,
    check_route_restrictions,
    classify_risk,
    compute_rainfall_score,
)

client = TestClient(app)


def test_health_and_dataset_counts():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["events"] == 34
    assert body["closures"] == 33
    assert body["segments"] == 12
    assert body["routes"] == 5


def test_missing_rainfall_is_unknown():
    assert compute_rainfall_score(None, None, None) is None
    assert classify_risk(None) == "Unknown"
    seg = assess_segment_risk(85, 82, 88, None, None, None)
    assert seg["risk_level"] == "Unknown"
    assert seg["overall_score"] is None


def test_hard_closure_restriction():
    res = check_route_restrictions(
        "RT-MAIN-SH01", "light_car", ["SEG-SH01-04"], ["SEG-SH01-03", "SEG-SH01-04"]
    )
    assert res["hard_restricted"] is True
    assert res["is_available"] is False


def test_heavy_vehicle_barred_on_kimadi():
    res = check_route_restrictions("RT-ALT-KIMADI", "heavy_vehicle", [], ["SEG-ALT-KIMADI"])
    assert res["hard_restricted"] is True
    assert res["is_available"] is False


def test_simulate_endpoint_flags_hypothetical():
    resp = client.post(
        "/api/simulate",
        json={
            "route_id": "RT-MAIN-SH01",
            "rainfall_increase_pct": 100,
            "rainfall_duration_hours": 6,
            "antecedent_rain_72h_mm": 50,
            "closed_segment_ids": ["SEG-SH01-04"],
            "departure_hour": 22,
            "vehicle_type": "light_car",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["is_hypothetical"] is True
    assert data["restrictions"]["hard_restricted"] is True
