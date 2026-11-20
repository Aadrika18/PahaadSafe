export type RiskLevel =
  | 'Low'
  | 'Moderate'
  | 'Elevated'
  | 'High'
  | 'Very high'
  | 'Unknown';

export type VehicleType = 'two_wheeler' | 'light_car' | 'suv' | 'heavy_vehicle';

export interface CorridorLocation {
  feature_id: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  road_segment_id: string;
  coordinate_status: string;
  est_pwd_chainage_km: number | null;
  is_origin_candidate: boolean;
  is_destination_candidate: boolean;
  notes: string;
}

export interface RoadSegment {
  road_segment_id: string;
  road_or_route: string;
  segment_name: string;
  start_lat: number;
  start_lon: number;
  end_lat: number;
  end_lon: number;
  est_pwd_km_start: number | null;
  est_pwd_km_end: number | null;
  length_km: number;
  osm_road_names_and_notes: string;
  primary_rainfall_node: string;
  landslide_count: number;
  closure_count: number;
  full_closure_count: number;
  confirmed_closures_with_duration: number;
  median_closure_duration_hours: number | null;
  max_closure_duration_hours: number | null;
  susceptibility_score: number;
  disruption_score: number;
  vulnerability_score: number;
  baseline_static_score: number;
  baseline_risk_level: RiskLevel;
  geometry_coords: [number, number][]; // [lon, lat][]
}

export interface LandslideEvent {
  event_id: string;
  event_date: string;
  year: number;
  month: number;
  event_time_local: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  event_type: string;
  event_category: string;
  reported_cause: string;
  severity: string;
  road_blockage: string;
  closure_type: string;
  confirmed_duration_hours: number | null;
  rain_1h_mm: number | null;
  rain_3h_mm: number | null;
  rain_6h_mm: number | null;
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  road_segment_id: string;
  feature_id: string;
  source_url: string;
  confidence: string;
  notes: string;
}

export interface RoadClosure {
  closure_id: string;
  road: string;
  location_or_km: string;
  event_id: string;
  closure_start_local: string;
  reopening_time_local: string;
  closure_duration: string;
  closure_type: string;
  confirmed_duration_hours: number | null;
  reopening_conflict_status: string;
  road_segment_id: string;
  confidence: string;
  source_url: string;
  notes: string;
}

export interface AlternativeRoute {
  route_id: string;
  name: string;
  corridor_role: string;
  osm_connectivity_verified: boolean;
  distance_km: number;
  est_freeflow_min: number;
  num_vertices: number;
  monsoon_safety_rating: string;
  heavy_vehicle_suitability: string;
  known_monsoon_closures_2023_2026: string;
  limitations: string;
  road_sequence: string;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  segment_ids: string[];
}

export interface RiskContribution {
  factor: string;
  weight_pct: number;
  raw_score: number | null;
  weighted_contribution: number | null;
  status: 'available' | 'unavailable';
  detail: string;
}

export interface SegmentRiskAssessment {
  road_segment_id: string;
  segment_name: string;
  length_km: number;
  primary_rainfall_node: string;
  landslide_count: number;
  closure_count: number;
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  rain_1h_peak_mm: number | null;
  susceptibility_score: number;
  rainfall_score: number | null;
  disruption_score: number;
  vulnerability_score: number;
  overall_score: number | null;
  risk_level: RiskLevel;
  hard_closed: boolean;
  closure_reason: string | null;
  data_source: string;
}

export interface RouteRiskAssessment {
  route_id: string;
  route_name: string;
  corridor_role: string;
  distance_km: number;
  est_freeflow_min: number | null;
  osm_connectivity_verified: boolean;
  monsoon_safety_rating: string;
  heavy_vehicle_allowed: boolean;
  hard_restricted: boolean;
  restriction_reasons: string[];
  is_available: boolean;
  distance_weighted_score: number | null;
  max_segment_score: number | null;
  overall_score: number | null;
  risk_level: RiskLevel;
  historical_landslide_exposure: number;
  historical_closure_exposure: number;
  forecast_rain_24h_mm: number | null;
  forecast_rain_72h_mm: number | null;
  vulnerable_segments: string[];
  segment_assessments: SegmentRiskAssessment[];
  contributions: RiskContribution[];
  explanation: string[];
  missing_data_notes: string[];
}

export interface WeatherForecastPoint {
  time: string;
  precipitation_mm: number;
  rain_mm: number;
  temperature_c: number;
  relative_humidity_pct: number;
  wind_speed_kmh: number;
  weather_code: number;
  weather_label: string;
}

export interface DailyWeatherSummary {
  date: string;
  precipitation_sum_mm: number;
  precipitation_hours: number;
  temp_max_c: number;
  temp_min_c: number;
  wind_max_kmh: number;
  weather_code: number;
  weather_label: string;
  rain_72h_rolling_mm: number;
  is_past_observation_window: boolean;
}

export interface CorridorWeatherBundle {
  status: 'ok' | 'degraded' | 'unavailable';
  source: string;
  retrieved_at_utc: string;
  timezone: string;
  forecast_horizon_start: string | null;
  forecast_horizon_end: string | null;
  error_message: string | null;
  nodes: Record<
    string,
    {
      node_id: string;
      label: string;
      latitude: number;
      longitude: number;
      elevation_label: string;
      hourly: WeatherForecastPoint[];
      daily: DailyWeatherSummary[];
    }
  >;
}

export interface PlanRequest {
  origin_id: string;
  destination_id: string;
  travel_date: string;
  departure_time: string;
  vehicle_type: VehicleType;
  return_date?: string;
}

export interface PlanResponse {
  request: PlanRequest;
  origin: CorridorLocation;
  destination: CorridorLocation;
  disclaimer: string;
  data_provenance: {
    forecast_status: 'available' | 'beyond_horizon' | 'api_unavailable';
    forecast_horizon_start: string | null;
    forecast_horizon_end: string | null;
    forecast_retrieved_at_utc: string | null;
    weather_source: string;
    historical_dataset_span: string;
  };
  weather_summary: {
    available: boolean;
    condition_label: string;
    departure_hour_rain_mm: number | null;
    rain_24h_mm: number | null;
    rain_72h_mm: number | null;
    temp_c: number | null;
    humidity_pct: number | null;
    wind_kmh: number | null;
    hourly_window: WeatherForecastPoint[];
  };
  primary_route: RouteRiskAssessment;
  alternative_routes: RouteRiskAssessment[];
  experimental_ml: {
    available: boolean;
    label: string;
    corridor_day_probability: number | null;
    model_note: string;
  };
  return_date_assessment: {
    date: string;
    forecast_available: boolean;
    risk_level: RiskLevel;
    score: number | null;
    rain_24h_mm: number | null;
    note: string;
  } | null;
  recommendation_summary: string[];
  missing_or_unavailable: string[];
}

export interface CalendarDayAssessment {
  date: string;
  in_forecast_horizon: boolean;
  is_past_window: boolean;
  risk_level: RiskLevel;
  score: number | null;
  static_susceptibility_score: number;
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  peak_1h_rain_mm: number | null;
  weather_label: string;
  temp_min_c: number | null;
  temp_max_c: number | null;
  wind_max_kmh: number | null;
  hourly: WeatherForecastPoint[];
  segment_risks: {
    road_segment_id: string;
    segment_name: string;
    score: number | null;
    risk_level: RiskLevel;
    rain_24h_mm: number | null;
  }[];
  contributing_factors: string[];
  best_departure_windows: {
    window_label: string;
    start_hour: number;
    end_hour: number;
    avg_rain_mm_hr: number;
    max_rain_mm_hr: number;
    comparative_score: number | null;
    note: string;
  }[];
}

export interface MLEvaluationReport {
  status: 'experimental_small_sample';
  dataset_size: number;
  positive_events: number;
  negative_non_events: number;
  high_rain_non_events: number;
  baseline_non_events: number;
  validation_scheme: string;
  target_leakage_note: string;
  features_used: string[];
  models: {
    name: string;
    accuracy: number;
    precision: number;
    recall: number;
    f1_score: number;
    roc_auc: number;
    confusion_matrix: {
      tp: number;
      fp: number;
      tn: number;
      fn: number;
    };
    feature_importance: {
      feature: string;
      label: string;
      importance: number;
      direction: 'positive' | 'negative' | 'non-linear';
    }[];
  }[];
  limitations: string[];
}

export interface SimulationRequest {
  route_id: string;
  rainfall_increase_pct: number;
  rainfall_duration_hours: number;
  antecedent_rain_72h_mm: number;
  closed_segment_ids: string[];
  departure_hour: number;
  vehicle_type: VehicleType;
}

export interface SimulationResponse {
  is_hypothetical: true;
  label: string;
  disclaimer: string;
  baseline: RouteRiskAssessment;
  simulated: RouteRiskAssessment;
  deltas: {
    score_delta: number | null;
    rain_24h_delta_mm: number;
    rain_72h_delta_mm: number;
    risk_level_changed: boolean;
    newly_closed: boolean;
  };
}
