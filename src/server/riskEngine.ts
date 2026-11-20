import type {
  AlternativeRoute,
  CalendarDayAssessment,
  CorridorLocation,
  CorridorWeatherBundle,
  PlanRequest,
  PlanResponse,
  RiskContribution,
  RiskLevel,
  RoadSegment,
  RouteRiskAssessment,
  SegmentRiskAssessment,
  SimulationRequest,
  SimulationResponse,
  VehicleType,
  WeatherForecastPoint,
} from '../types/pahaadsafe.js';
import type { DataStore } from './dataStore.js';
import { predictExperimentalCorridorDay } from './mlEvaluator.js';

export const ACADEMIC_DISCLAIMER =
  'PahaadSafe is an academic and research-oriented decision-support prototype. It is NOT an officially certified road safety or emergency warning system and is not a substitute for official IMD, Uttarakhand PWD, SDRF, or district administration advisories. Never assume any mountain road is guaranteed safe.';

export function classifyRisk(score: number | null): RiskLevel {
  if (score === null || !Number.isFinite(score)) return 'Unknown';
  if (score < 22) return 'Low';
  if (score < 40) return 'Moderate';
  if (score < 58) return 'Elevated';
  if (score < 76) return 'High';
  return 'Very high';
}

export function describeRiskClassification(level: RiskLevel): string {
  switch (level) {
    case 'Low':
      return 'Relatively favourable conditions (low historical & forecast triggers; maintain standard mountain vigilance)';
    case 'Moderate':
      return 'Caution (moderate terrain susceptibility or light precipitation indicators)';
    case 'Elevated':
      return 'Increased concern (notable rainfall exposure or recurrent slide segment history)';
    case 'High':
      return 'Consider postponement (high combined rainfall and historical disruption exposure)';
    case 'Very high':
      return 'Significant risk indicators (severe rainfall / critical instability / restricted corridor)';
    case 'Unknown':
    default:
      return 'Insufficient data (weather forecast unavailable or outside forecast horizon)';
  }
}

export function computeRainfallScore(
  rain24h: number | null,
  rain72h: number | null,
  rain1hPeak: number | null
): number | null {
  if (rain24h === null) return null;
  const r24 = Math.max(0, rain24h);
  const r72 = rain72h !== null ? Math.max(0, rain72h) : r24;
  const r1 = rain1hPeak !== null ? Math.max(0, rain1hPeak) : r24 / 12;

  // Empirical calibration against ECMWF IFS 9km corridor events:
  // 24h median event = 12.6mm, high >= 45mm, severe >= 85mm
  // 72h median event = 42.4mm, high >= 95mm, severe >= 160mm
  const s24 = Math.min(100, (r24 / 80) * 85 + (r24 >= 12.6 ? 12 : 0));
  const s72 = Math.min(100, (r72 / 150) * 85 + (r72 >= 42.4 ? 12 : 0));
  const s1 = Math.min(100, (r1 / 20) * 90);

  return Math.round(Math.min(100, 0.45 * s24 + 0.35 * s72 + 0.2 * s1));
}

function getDepartureHour(departureTime: string): number {
  const parts = departureTime.split(':');
  const h = Number(parts[0]);
  return Number.isFinite(h) ? Math.max(0, Math.min(23, h)) : 8;
}

function extractDayWeatherForNode(
  weather: CorridorWeatherBundle | null,
  nodeId: string,
  date: string,
  departureHour: number
): {
  available: boolean;
  rain24h: number | null;
  rain72h: number | null;
  rain1hPeak: number | null;
  departureHourRain: number | null;
  tempC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  weatherLabel: string;
  hourlyDay: WeatherForecastPoint[];
} {
  if (!weather || weather.status === 'unavailable') {
    return {
      available: false,
      rain24h: null,
      rain72h: null,
      rain1hPeak: null,
      departureHourRain: null,
      tempC: null,
      humidityPct: null,
      windKmh: null,
      weatherLabel: 'Weather API unavailable',
      hourlyDay: [],
    };
  }

  const node = weather.nodes[nodeId] || weather.nodes['CORR_MID_GALOGI'];
  if (!node) {
    return {
      available: false,
      rain24h: null,
      rain72h: null,
      rain1hPeak: null,
      departureHourRain: null,
      tempC: null,
      humidityPct: null,
      windKmh: null,
      weatherLabel: 'Node weather unavailable',
      hourlyDay: [],
    };
  }

  const dailyMatch = node.daily.find((d) => d.date === date);
  const hourlyDay = node.hourly.filter((h) => h.time.startsWith(date));

  if (!dailyMatch && hourlyDay.length === 0) {
    return {
      available: false,
      rain24h: null,
      rain72h: null,
      rain1hPeak: null,
      departureHourRain: null,
      tempC: null,
      humidityPct: null,
      windKmh: null,
      weatherLabel: 'Date outside Open-Meteo forecast horizon',
      hourlyDay: [],
    };
  }

  const rain24h = dailyMatch
    ? dailyMatch.precipitation_sum_mm
    : Number(
        hourlyDay.reduce((acc, p) => acc + p.precipitation_mm, 0).toFixed(2)
      );
  const rain72h = dailyMatch ? dailyMatch.rain_72h_rolling_mm : null;
  const rain1hPeak =
    hourlyDay.length > 0
      ? Math.max(...hourlyDay.map((p) => p.precipitation_mm))
      : null;

  const hh = String(departureHour).padStart(2, '0');
  const depPoint =
    hourlyDay.find((p) => p.time.includes(`T${hh}:`)) || hourlyDay[0] || null;

  return {
    available: true,
    rain24h,
    rain72h,
    rain1hPeak,
    departureHourRain: depPoint ? depPoint.precipitation_mm : null,
    tempC: depPoint ? depPoint.temperature_c : dailyMatch?.temp_max_c ?? null,
    humidityPct: depPoint ? depPoint.relative_humidity_pct : null,
    windKmh: depPoint ? depPoint.wind_speed_kmh : dailyMatch?.wind_max_kmh ?? null,
    weatherLabel: depPoint?.weather_label || dailyMatch?.weather_label || 'Forecast available',
    hourlyDay,
  };
}

export function assessSegment(
  seg: RoadSegment,
  opts: {
    rain24h: number | null;
    rain72h: number | null;
    rain1hPeak: number | null;
    departureHour: number;
    hardClosed?: boolean;
    closureReason?: string | null;
    weatherSourceLabel?: string;
  }
): SegmentRiskAssessment {
  const rainScore = computeRainfallScore(
    opts.rain24h,
    opts.rain72h,
    opts.rain1hPeak
  );

  const isNight = opts.departureHour >= 20 || opts.departureHour < 5;
  const nightModifier = isNight ? 5 : 0;

  let overall: number | null = null;
  if (rainScore !== null) {
    const weighted =
      0.35 * seg.susceptibility_score +
      0.3 * rainScore +
      0.2 * seg.disruption_score +
      0.15 * seg.vulnerability_score +
      nightModifier;
    overall = Math.min(100, Math.round(weighted));
  }

  return {
    road_segment_id: seg.road_segment_id,
    segment_name: seg.segment_name,
    length_km: seg.length_km,
    primary_rainfall_node: seg.primary_rainfall_node,
    landslide_count: seg.landslide_count,
    closure_count: seg.closure_count,
    rain_24h_mm: opts.rain24h,
    rain_72h_mm: opts.rain72h,
    rain_1h_peak_mm: opts.rain1hPeak,
    susceptibility_score: seg.susceptibility_score,
    rainfall_score: rainScore,
    disruption_score: seg.disruption_score,
    vulnerability_score: seg.vulnerability_score,
    overall_score: opts.hardClosed ? 100 : overall,
    risk_level: opts.hardClosed ? 'Very high' : classifyRisk(overall),
    hard_closed: Boolean(opts.hardClosed),
    closure_reason: opts.closureReason || null,
    data_source:
      opts.weatherSourceLabel ||
      'Historical dataset (2023–2026) + Open-Meteo Forecast',
  };
}

function getRelevantMainSegments(
  store: DataStore,
  origin?: CorridorLocation,
  destination?: CorridorLocation
): RoadSegment[] {
  const sh01 = store.segments.filter((s) =>
    s.road_segment_id.startsWith('SEG-SH01-0')
  );
  if (!origin || !destination) return sh01;

  const idxA = sh01.findIndex((s) => s.road_segment_id === origin.road_segment_id);
  const idxB = sh01.findIndex((s) => s.road_segment_id === destination.road_segment_id);

  if (idxA >= 0 && idxB >= 0) {
    const lo = Math.min(idxA, idxB);
    const hi = Math.max(idxA, idxB);
    return sh01.slice(lo, hi + 1);
  }
  return sh01;
}

export function assessRoute(
  store: DataStore,
  route: AlternativeRoute,
  opts: {
    weather: CorridorWeatherBundle | null;
    date: string;
    departureHour: number;
    vehicleType: VehicleType;
    origin?: CorridorLocation;
    destination?: CorridorLocation;
    closedSegmentIds?: string[];
    weatherOverride?: {
      rain24h: number;
      rain72h: number;
      rain1hPeak: number;
      sourceLabel: string;
    };
  }
): RouteRiskAssessment {
  const closedSet = new Set(opts.closedSegmentIds || []);
  const targetSegments =
    route.route_id === 'RT-MAIN-SH01'
      ? getRelevantMainSegments(store, opts.origin, opts.destination)
      : store.segments.filter((s) => route.segment_ids.includes(s.road_segment_id));

  const segAssessments: SegmentRiskAssessment[] = targetSegments.map((seg) => {
    let rain24h: number | null = null;
    let rain72h: number | null = null;
    let rain1hPeak: number | null = null;
    let sourceLabel = 'Static historical baseline only (forecast unavailable)';

    if (opts.weatherOverride) {
      rain24h = opts.weatherOverride.rain24h;
      rain72h = opts.weatherOverride.rain72h;
      rain1hPeak = opts.weatherOverride.rain1hPeak;
      sourceLabel = opts.weatherOverride.sourceLabel;
    } else {
      const w = extractDayWeatherForNode(
        opts.weather,
        seg.primary_rainfall_node,
        opts.date,
        opts.departureHour
      );
      if (w.available) {
        rain24h = w.rain24h;
        rain72h = w.rain72h;
        rain1hPeak = w.rain1hPeak;
        sourceLabel = `Open-Meteo (${seg.primary_rainfall_node}) + Repo Historicals`;
      }
    }

    const isClosed = closedSet.has(seg.road_segment_id);
    return assessSegment(seg, {
      rain24h,
      rain72h,
      rain1hPeak,
      departureHour: opts.departureHour,
      hardClosed: isClosed,
      closureReason: isClosed
        ? 'Confirmed / simulated road segment closure active'
        : null,
      weatherSourceLabel: sourceLabel,
    });
  });

  const restrictionReasons: string[] = [];
  const anyHardClosed = segAssessments.some((s) => s.hard_closed);
  if (anyHardClosed) {
    restrictionReasons.push(
      'One or more road segments along this route have a confirmed or simulated closure. Route is unavailable.'
    );
  }

  let heavyVehicleAllowed = true;
  if (
    opts.vehicleType === 'heavy_vehicle' &&
    (route.route_id === 'RT-ALT-KIMADI' || route.route_id === 'RT-CAND-SAHASTRADHARA')
  ) {
    heavyVehicleAllowed = false;
    restrictionReasons.push(
      route.route_id === 'RT-ALT-KIMADI'
        ? 'Heavy vehicles & buses are barred on SH-79 Kimadi route (22/24 km single-lane, no crash barriers).'
        : 'Heavy vehicles cannot traverse Sahastradhara/Maldevta–Suwakholi candidate (7.0/8.7 km unmetalled track).'
    );
  }

  if (route.route_id === 'RT-CAND-SAHASTRADHARA') {
    restrictionReasons.push(
      'Unverified candidate: OSM & PWD Master Plan Project 17 confirm no direct paved bypass (Maldevta–Suwakholi is 80% unmetalled and flash-flood prone).'
    );
  }

  const hardRestricted =
    anyHardClosed || !heavyVehicleAllowed || !route.osm_connectivity_verified;
  const isAvailable = !anyHardClosed && heavyVehicleAllowed && route.osm_connectivity_verified;

  // Aggregate distance-weighted and max segment scores
  const availableSegs = segAssessments.filter((s) => s.overall_score !== null);
  const totalLen = availableSegs.reduce((a, b) => a + b.length_km, 0);

  let distWeighted: number | null = null;
  let maxSegScore: number | null = null;
  let overallScore: number | null = null;

  if (availableSegs.length > 0 && totalLen > 0) {
    distWeighted = Math.round(
      availableSegs.reduce((acc, s) => acc + (s.overall_score || 0) * s.length_km, 0) /
        totalLen
    );
    maxSegScore = Math.max(...availableSegs.map((s) => s.overall_score || 0));
    // Bottleneck-aware route score: 65% max segment + 35% distance-weighted
    overallScore = anyHardClosed
      ? 100
      : Math.round(0.65 * maxSegScore + 0.35 * distWeighted);
  }

  // Factor contributions (weighted across route segments)
  const avgOrNull = (vals: (number | null)[]): number | null => {
    const valid = vals.filter((v): v is number => v !== null);
    if (valid.length === 0) return null;
    return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  };

  const routeSusc =
    segAssessments.length > 0
      ? Math.round(
          Math.max(...segAssessments.map((s) => s.susceptibility_score)) * 0.6 +
            (avgOrNull(segAssessments.map((s) => s.susceptibility_score)) || 0) * 0.4
        )
      : 0;
  const routeRain = avgOrNull(segAssessments.map((s) => s.rainfall_score));
  const routeDisr =
    segAssessments.length > 0
      ? Math.round(
          Math.max(...segAssessments.map((s) => s.disruption_score)) * 0.6 +
            (avgOrNull(segAssessments.map((s) => s.disruption_score)) || 0) * 0.4
        )
      : 0;
  const routeVuln =
    segAssessments.length > 0
      ? Math.round(
          Math.max(...segAssessments.map((s) => s.vulnerability_score)) * 0.6 +
            (avgOrNull(segAssessments.map((s) => s.vulnerability_score)) || 0) * 0.4
        )
      : 0;

  const avgRain24 = avgOrNull(segAssessments.map((s) => s.rain_24h_mm));
  const avgRain72 = avgOrNull(segAssessments.map((s) => s.rain_72h_mm));

  const contributions: RiskContribution[] = [
    {
      factor: 'Landslide susceptibility',
      weight_pct: 35,
      raw_score: routeSusc,
      weighted_contribution: Number((0.35 * routeSusc).toFixed(1)),
      status: 'available',
      detail: `Derived from ${segAssessments.reduce((a, b) => a + b.landslide_count, 0)} documented landslide events along traversed segments.`,
    },
    {
      factor: 'Forecast rainfall exposure',
      weight_pct: 30,
      raw_score: routeRain,
      weighted_contribution:
        routeRain !== null ? Number((0.3 * routeRain).toFixed(1)) : null,
      status: routeRain !== null ? 'available' : 'unavailable',
      detail:
        routeRain !== null
          ? `24h accumulation ${avgRain24 ?? 0} mm and 72h rolling ${avgRain72 ?? 0} mm vs corridor monsoon baseline.`
          : 'Unavailable: requested travel date falls outside Open-Meteo forecast horizon or weather API is unreachable.',
    },
    {
      factor: 'Historical road disruption',
      weight_pct: 20,
      raw_score: routeDisr,
      weighted_contribution: Number((0.2 * routeDisr).toFixed(1)),
      status: 'available',
      detail: `Derived from ${segAssessments.reduce((a, b) => a + b.closure_count, 0)} documented closures / disruption events (2023–2026).`,
    },
    {
      factor: 'Road vulnerability',
      weight_pct: 15,
      raw_score: routeVuln,
      weighted_contribution: Number((0.15 * routeVuln).toFixed(1)),
      status: 'available',
      detail: route.limitations || 'PWD / OSM geometric carriageway & drainage profile.',
    },
  ];

  const vulnerableSegs = segAssessments
    .filter((s) => (s.overall_score ?? s.susceptibility_score) >= 55)
    .map((s) => `${s.road_segment_id}: ${s.segment_name}`);

  const explanation: string[] = [];
  if (anyHardClosed) {
    explanation.push(
      'HARD RESTRICTION: Confirmed or simulated road closure prevents passage; closure is never averaged into a numeric risk score.'
    );
  }
  if (routeRain === null) {
    explanation.push(
      'Dynamic forecast unavailable for this date; risk classification is set to Unknown rather than inventing future rainfall.'
    );
  } else if (avgRain24 !== null && avgRain24 >= 12.6) {
    explanation.push(
      `Forecast 24h precipitation (${avgRain24} mm) exceeds the corridor historical event median (12.6 mm).`
    );
  } else {
    explanation.push(
      `Forecast precipitation (${avgRain24 ?? 0} mm / 24h) is below the monsoon trigger median, though structural slope vulnerability remains.`
    );
  }

  if (route.route_id === 'RT-MAIN-SH01' && segAssessments.some((s) => s.road_segment_id === 'SEG-SH01-04')) {
    explanation.push(
      'Route traverses SEG-SH01-04 (Pani Wala Bend–Kolukhet–Galogi), which accounts for 20 of 34 (58.8%) documented corridor events.'
    );
  } else if (route.route_id === 'RT-ALT-KIMADI') {
    explanation.push(
      'SH-79 Kimadi is narrower (22/24 km single-lane, no crash barriers) and failed simultaneously with SH-01 during multiple 2023–2026 monsoons.'
    );
  } else if (route.route_id.startsWith('RT-ALT-KEMPTY')) {
    explanation.push(
      `Long detour (${route.distance_km} km) along NH-707A/NH-507; highway-class in dry weather but contains documented active washout zones (Kempty, Dimta Band, Lakhwar).`
    );
  }

  const missingNotes: string[] = [];
  if (routeRain === null) {
    missingNotes.push('Forecast precipitation unavailable beyond Open-Meteo 14-day window.');
  }
  if (route.route_id === 'RT-ALT-KEMPTY-CHADOGI') {
    missingNotes.push('Official PWD load-limit / carriageway width bulletin unavailable for local Chadogi link.');
  }
  if (route.route_id !== 'RT-MAIN-SH01') {
    missingNotes.push('Point-level landslide coordinates for alternate highways are less densely cataloged than SH-01.');
  }

  return {
    route_id: route.route_id,
    route_name: route.name,
    corridor_role: route.corridor_role,
    distance_km: route.distance_km,
    est_freeflow_min: route.est_freeflow_min,
    osm_connectivity_verified: route.osm_connectivity_verified,
    monsoon_safety_rating: route.monsoon_safety_rating,
    heavy_vehicle_allowed: heavyVehicleAllowed,
    hard_restricted: hardRestricted,
    restriction_reasons: restrictionReasons,
    is_available: isAvailable,
    distance_weighted_score: distWeighted,
    max_segment_score: maxSegScore,
    overall_score: overallScore,
    risk_level: anyHardClosed ? 'Very high' : classifyRisk(overallScore),
    historical_landslide_exposure: segAssessments.reduce((a, b) => a + b.landslide_count, 0),
    historical_closure_exposure: segAssessments.reduce((a, b) => a + b.closure_count, 0),
    forecast_rain_24h_mm: avgRain24,
    forecast_rain_72h_mm: avgRain72,
    vulnerable_segments: vulnerableSegs,
    segment_assessments: segAssessments,
    contributions,
    explanation,
    missing_data_notes: missingNotes,
  };
}

export function buildPlanAssessment(
  store: DataStore,
  weather: CorridorWeatherBundle,
  req: PlanRequest
): PlanResponse {
  const origin =
    store.locations.find((l) => l.feature_id === req.origin_id) ||
    store.locations[0];
  const destination =
    store.locations.find((l) => l.feature_id === req.destination_id) ||
    store.locations.find((l) => l.feature_id === 'LOC-017') ||
    store.locations[store.locations.length - 1];

  const depHour = getDepartureHour(req.departure_time);
  const mainWeather = extractDayWeatherForNode(
    weather,
    'CORR_MID_GALOGI',
    req.travel_date,
    depHour
  );

  const forecastStatus: PlanResponse['data_provenance']['forecast_status'] =
    weather.status === 'unavailable'
      ? 'api_unavailable'
      : mainWeather.available
        ? 'available'
        : 'beyond_horizon';

  const mainRouteObj =
    store.routes.find((r) => r.route_id === 'RT-MAIN-SH01') || store.routes[0];
  const altRouteObjs = store.routes.filter((r) => r.route_id !== 'RT-MAIN-SH01');

  const primaryAssessment = assessRoute(store, mainRouteObj, {
    weather,
    date: req.travel_date,
    departureHour: depHour,
    vehicleType: req.vehicle_type,
    origin,
    destination,
  });

  const altAssessments = altRouteObjs.map((rt) =>
    assessRoute(store, rt, {
      weather,
      date: req.travel_date,
      departureHour: depHour,
      vehicleType: req.vehicle_type,
      origin,
      destination,
    })
  );

  // Experimental ML corridor-day inference
  let mlProb: number | null = null;
  if (mainWeather.available) {
    const r24 = mainWeather.rain24h ?? 0;
    const r72 = mainWeather.rain72h ?? r24;
    const r1 = mainWeather.rain1hPeak ?? 0;
    const hourlyP = mainWeather.hourlyDay.map((h) => h.precipitation_mm);
    let max3 = 0;
    let max6 = 0;
    for (let i = 0; i < hourlyP.length; i++) {
      const s3 = hourlyP.slice(i, i + 3).reduce((a, b) => a + b, 0);
      const s6 = hourlyP.slice(i, i + 6).reduce((a, b) => a + b, 0);
      if (s3 > max3) max3 = s3;
      if (s6 > max6) max6 = s6;
    }
    const month = Number(req.travel_date.slice(5, 7)) || 7;
    mlProb = predictExperimentalCorridorDay(store, {
      rain_1h_mm: r1,
      rain_3h_mm: max3,
      rain_6h_mm: max6,
      rain_24h_mm: r24,
      rain_72h_mm: r72,
      month,
    });
  }

  let returnAssessment: PlanResponse['return_date_assessment'] = null;
  if (req.return_date) {
    const retWeather = extractDayWeatherForNode(
      weather,
      'CORR_MID_GALOGI',
      req.return_date,
      depHour
    );
    const retRoute = assessRoute(store, mainRouteObj, {
      weather,
      date: req.return_date,
      departureHour: depHour,
      vehicleType: req.vehicle_type,
      origin,
      destination,
    });
    returnAssessment = {
      date: req.return_date,
      forecast_available: retWeather.available,
      risk_level: retRoute.risk_level,
      score: retRoute.overall_score,
      rain_24h_mm: retWeather.rain24h,
      note: retWeather.available
        ? `${retRoute.risk_level} risk estimate on return date (${retWeather.rain24h ?? 0} mm/24h forecast).`
        : 'Return date falls outside Open-Meteo forecast horizon; weather risk unavailable.',
    };
  }

  const recommendations: string[] = [];
  if (!mainWeather.available) {
    recommendations.push(
      `Forecast weather is unavailable for ${req.travel_date} (Open-Meteo horizon covers ${weather.forecast_horizon_start ?? 'N/A'} to ${weather.forecast_horizon_end ?? 'N/A'}). Re-run within 14 days of travel.`
    );
  } else {
    recommendations.push(
      `Primary corridor (SH-01) is classified ${primaryAssessment.risk_level} (${primaryAssessment.overall_score}/100): ${describeRiskClassification(primaryAssessment.risk_level)}.`
    );
  }
  if (depHour >= 20 || depHour < 5) {
    recommendations.push(
      'Nighttime hill departure selected (20:00–05:00 IST): reduced rockfall visibility and slower JCB clearance response increase travel risk.'
    );
  }
  recommendations.push(
    'Verify live local police / district PWD advisories before crossing SEG-SH01-04 (Pani Wala Bend–Galogi) and SEG-SH01-03 (Shiv Mandir Bailey bridge).'
  );

  const missingOrUnavailable: string[] = [];
  if (!mainWeather.available) {
    missingOrUnavailable.push(
      `Hourly and daily weather forecasts for ${req.travel_date} (outside forecast horizon or API unavailable).`
    );
  }
  missingOrUnavailable.push(
    'Real-time PWD live traffic / active barrier status is not available via public API; closures in repository reflect verified 2023–2026 historical events.'
  );
  missingOrUnavailable.push(
    'Hill-slope rain gauge observations at Galogi / Mussoorie WMO 42112 are unavailable publicly; forecasts use Open-Meteo gridded models.'
  );

  return {
    request: req,
    origin,
    destination,
    disclaimer: ACADEMIC_DISCLAIMER,
    data_provenance: {
      forecast_status: forecastStatus,
      forecast_horizon_start: weather.forecast_horizon_start,
      forecast_horizon_end: weather.forecast_horizon_end,
      forecast_retrieved_at_utc: weather.retrieved_at_utc,
      weather_source: weather.source,
      historical_dataset_span: store.dataQualityNotes.date_span,
    },
    weather_summary: {
      available: mainWeather.available,
      condition_label: mainWeather.weatherLabel,
      departure_hour_rain_mm: mainWeather.departureHourRain,
      rain_24h_mm: mainWeather.rain24h,
      rain_72h_mm: mainWeather.rain72h,
      temp_c: mainWeather.tempC,
      humidity_pct: mainWeather.humidityPct,
      wind_kmh: mainWeather.windKmh,
      hourly_window: mainWeather.hourlyDay,
    },
    primary_route: primaryAssessment,
    alternative_routes: altAssessments,
    experimental_ml: {
      available: mlProb !== null,
      label: 'Experimental Corridor-Day Susceptibility (Random Forest LOYO-CV, n=58)',
      corridor_day_probability: mlProb,
      model_note:
        'Experimental research indicator trained on 58 historical monsoon event/control days; do not interpret as a safety guarantee.',
    },
    return_date_assessment: returnAssessment,
    recommendation_summary: recommendations,
    missing_or_unavailable: missingOrUnavailable,
  };
}

export function buildCalendarExplorer(
  store: DataStore,
  weather: CorridorWeatherBundle,
  params: {
    startDate: string;
    endDate: string;
    preferredStartHour: number;
    preferredEndHour: number;
  }
): {
  horizon_start: string | null;
  horizon_end: string | null;
  days: CalendarDayAssessment[];
  best_windows: {
    date: string;
    window_label: string;
    avg_rain_mm_hr: number;
    daily_risk_level: RiskLevel;
    daily_score: number | null;
    note: string;
  }[];
} {
  const start = new Date(`${params.startDate}T00:00:00Z`);
  const end = new Date(`${params.endDate}T00:00:00Z`);
  const days: CalendarDayAssessment[] = [];
  const sh01Segs = store.segments.filter((s) =>
    s.road_segment_id.startsWith('SEG-SH01-0')
  );
  const mainRoute =
    store.routes.find((r) => r.route_id === 'RT-MAIN-SH01') || store.routes[0];

  const staticRouteAvg = Math.round(
    sh01Segs.reduce((a, b) => a + b.baseline_static_score * b.length_km, 0) /
      Math.max(1, sh01Segs.reduce((a, b) => a + b.length_km, 0))
  );

  // Cap range to 31 days max
  for (let d = new Date(start), count = 0; d <= end && count < 31; d.setUTCDate(d.getUTCDate() + 1), count++) {
    const dateStr = d.toISOString().slice(0, 10);
    const midDaily = weather.nodes['CORR_MID_GALOGI']?.daily.find(
      (x) => x.date === dateStr
    );
    const wMid = extractDayWeatherForNode(
      weather,
      'CORR_MID_GALOGI',
      dateStr,
      params.preferredStartHour
    );

    if (!wMid.available) {
      days.push({
        date: dateStr,
        in_forecast_horizon: false,
        is_past_window: false,
        risk_level: 'Unknown',
        score: null,
        static_susceptibility_score: staticRouteAvg,
        rain_24h_mm: null,
        rain_72h_mm: null,
        peak_1h_rain_mm: null,
        weather_label: 'Outside Open-Meteo forecast horizon',
        temp_min_c: null,
        temp_max_c: null,
        wind_max_kmh: null,
        hourly: [],
        segment_risks: sh01Segs.map((s) => ({
          road_segment_id: s.road_segment_id,
          segment_name: s.segment_name,
          score: null,
          risk_level: 'Unknown',
          rain_24h_mm: null,
        })),
        contributing_factors: [
          'Forecast precipitation unavailable beyond Open-Meteo 14-day horizon.',
          `Static historical susceptibility baseline along SH-01 remains ${staticRouteAvg}/100 (driven by SEG-SH01-04 Galogi–PWB).`,
        ],
        best_departure_windows: [],
      });
      continue;
    }

    const assessed = assessRoute(store, mainRoute, {
      weather,
      date: dateStr,
      departureHour: params.preferredStartHour,
      vehicleType: 'light_car',
    });

    // Compute 3-hour departure windows within user's preferred time range
    const pStart = Math.max(0, Math.min(21, params.preferredStartHour));
    const pEnd = Math.max(pStart + 1, Math.min(23, params.preferredEndHour));
    const windows: CalendarDayAssessment['best_departure_windows'] = [];

    for (let h = pStart; h <= pEnd - 1; h += 2) {
      const endH = Math.min(23, h + 2);
      const slice = wMid.hourlyDay.filter((pt) => {
        const ptH = Number(pt.time.slice(11, 13));
        return ptH >= h && ptH <= endH;
      });
      if (slice.length === 0) continue;
      const avgR = slice.reduce((a, b) => a + b.precipitation_mm, 0) / slice.length;
      const maxR = Math.max(...slice.map((b) => b.precipitation_mm));
      const isNight = h >= 20 || h < 5;
      const compScore = Math.min(
        100,
        Math.round((assessed.overall_score || 0) + avgR * 3 + (isNight ? 6 : 0))
      );

      windows.push({
        window_label: `${String(h).padStart(2, '0')}:00–${String(endH).padStart(2, '0')}:00 IST`,
        start_hour: h,
        end_hour: endH,
        avg_rain_mm_hr: Number(avgR.toFixed(2)),
        max_rain_mm_hr: Number(maxR.toFixed(2)),
        comparative_score: compScore,
        note: isNight
          ? 'Lower daytime rainfall does not offset nighttime visibility hazard.'
          : avgR < 0.2
            ? 'Comparatively lower precipitation window; monitor antecedent slope saturation.'
            : 'Active precipitation forecast during window.',
      });
    }
    windows.sort(
      (a, b) => (a.comparative_score ?? 999) - (b.comparative_score ?? 999)
    );

    const factors: string[] = [];
    factors.push(
      `Forecast 24h rain: ${wMid.rain24h ?? 0} mm; 72h rolling: ${wMid.rain72h ?? 0} mm.`
    );
    factors.push(
      `Peak corridor segment: ${assessed.segment_assessments.sort((a, b) => (b.overall_score ?? 0) - (a.overall_score ?? 0))[0]?.road_segment_id} (${assessed.max_segment_score}/100).`
    );
    if ((wMid.rain72h ?? 0) >= 42.4) {
      factors.push('Antecedent 72h rainfall reaches historical corridor event median (42.4 mm).');
    }

    days.push({
      date: dateStr,
      in_forecast_horizon: true,
      is_past_window: Boolean(midDaily?.is_past_observation_window),
      risk_level: assessed.risk_level,
      score: assessed.overall_score,
      static_susceptibility_score: staticRouteAvg,
      rain_24h_mm: wMid.rain24h,
      rain_72h_mm: wMid.rain72h,
      peak_1h_rain_mm: wMid.rain1hPeak,
      weather_label: wMid.weatherLabel,
      temp_min_c: midDaily?.temp_min_c ?? null,
      temp_max_c: midDaily?.temp_max_c ?? null,
      wind_max_kmh: midDaily?.wind_max_kmh ?? wMid.windKmh,
      hourly: wMid.hourlyDay,
      segment_risks: assessed.segment_assessments.map((s) => ({
        road_segment_id: s.road_segment_id,
        segment_name: s.segment_name,
        score: s.overall_score,
        risk_level: s.risk_level,
        rain_24h_mm: s.rain_24h_mm,
      })),
      contributing_factors: factors,
      best_departure_windows: windows.slice(0, 4),
    });
  }

  // Rank comparatively favourable forecast windows across all future/today dates in horizon
  const validFuture = days.filter(
    (d) => d.in_forecast_horizon && !d.is_past_window && d.best_departure_windows.length > 0
  );
  const best_windows = validFuture
    .flatMap((d) =>
      d.best_departure_windows.slice(0, 1).map((w) => ({
        date: d.date,
        window_label: w.window_label,
        avg_rain_mm_hr: w.avg_rain_mm_hr,
        daily_risk_level: d.risk_level,
        daily_score: d.score,
        note: w.note,
      }))
    )
    .sort((a, b) => (a.daily_score ?? 999) - (b.daily_score ?? 999))
    .slice(0, 5);

  return {
    horizon_start: weather.forecast_horizon_start,
    horizon_end: weather.forecast_horizon_end,
    days,
    best_windows,
  };
}

export function runHypotheticalSimulation(
  store: DataStore,
  weather: CorridorWeatherBundle,
  req: SimulationRequest
): SimulationResponse {
  const route =
    store.routes.find((r) => r.route_id === req.route_id) || store.routes[0];
  const todayIst = new Date().toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });

  // Baseline using today's available weather (or explicit 0 mm fallback if offline so before/after works transparently)
  const wToday = extractDayWeatherForNode(
    weather,
    'CORR_MID_GALOGI',
    todayIst,
    req.departure_hour
  );
  const baseRain24 = wToday.available ? wToday.rain24h ?? 0 : 0;
  const baseRain72 = wToday.available ? wToday.rain72h ?? baseRain24 : 0;
  const baseRain1h = wToday.available ? wToday.rain1hPeak ?? 0 : 0;

  const baseline = assessRoute(store, route, {
    weather: null,
    date: todayIst,
    departureHour: 8,
    vehicleType: req.vehicle_type,
    weatherOverride: {
      rain24h: baseRain24,
      rain72h: baseRain72,
      rain1hPeak: baseRain1h,
      sourceLabel: wToday.available
        ? `Today (${todayIst}) Open-Meteo baseline`
        : 'Dry baseline reference (0 mm; live API unavailable)',
    },
  });

  // Apply hypothetical stressors
  const multiplier = 1 + Math.max(0, req.rainfall_increase_pct) / 100;
  const durationBoost = Math.max(0, req.rainfall_duration_hours) * 2.4;
  const simRain24 = Number((baseRain24 * multiplier + durationBoost).toFixed(1));
  const simRain72 = Number(
    Math.max(simRain24, req.antecedent_rain_72h_mm + simRain24).toFixed(1)
  );
  const simRain1h = Number(
    (
      Math.max(baseRain1h * multiplier, simRain24 / Math.max(1, req.rainfall_duration_hours || 6))
    ).toFixed(1)
  );

  const simulated = assessRoute(store, route, {
    weather: null,
    date: todayIst,
    departureHour: req.departure_hour,
    vehicleType: req.vehicle_type,
    closedSegmentIds: req.closed_segment_ids,
    weatherOverride: {
      rain24h: simRain24,
      rain72h: simRain72,
      rain1hPeak: simRain1h,
      sourceLabel: 'HYPOTHETICAL SCENARIO SIMULATION (User-configured stress test)',
    },
  });

  return {
    is_hypothetical: true,
    label: 'HYPOTHETICAL SCENARIO — NOT AN ACTUAL FORECAST OR LIVE ROAD STATUS',
    disclaimer:
      'All outputs below reflect user-defined hypothetical rainfall and closure parameters for stress-testing only. They do not represent actual weather forecasts or live road conditions.',
    baseline,
    simulated,
    deltas: {
      score_delta:
        simulated.overall_score !== null && baseline.overall_score !== null
          ? simulated.overall_score - baseline.overall_score
          : null,
      rain_24h_delta_mm: Number((simRain24 - baseRain24).toFixed(1)),
      rain_72h_delta_mm: Number((simRain72 - baseRain72).toFixed(1)),
      risk_level_changed: baseline.risk_level !== simulated.risk_level,
      newly_closed: !baseline.hard_restricted && simulated.hard_restricted,
    },
  };
}
