from typing import List, Literal, Optional
from pydantic import BaseModel, Field

RiskLevel = Literal["Low", "Moderate", "Elevated", "High", "Very high", "Unknown"]
VehicleType = Literal["two_wheeler", "light_car", "suv", "heavy_vehicle"]


class PlanRequest(BaseModel):
    origin_id: str
    destination_id: str
    travel_date: str
    departure_time: str = "08:00"
    vehicle_type: VehicleType = "light_car"
    return_date: Optional[str] = None


class SimulationRequest(BaseModel):
    route_id: str = "RT-MAIN-SH01"
    rainfall_increase_pct: float = Field(default=50.0, ge=0.0, le=500.0)
    rainfall_duration_hours: float = Field(default=6.0, ge=0.0, le=72.0)
    antecedent_rain_72h_mm: float = Field(default=45.0, ge=0.0, le=500.0)
    closed_segment_ids: List[str] = Field(default_factory=list)
    departure_hour: int = Field(default=8, ge=0, le=23)
    vehicle_type: VehicleType = "light_car"
