import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import type {
  AlternativeRoute,
  CorridorLocation,
  LandslideEvent,
  RiskLevel,
  RoadClosure,
  RoadSegment,
} from '../types/pahaadsafe.js';

export interface RainfallEventWindowRow {
  record_id: string;
  record_type: 'landslide_or_disruption_event' | 'high_rain_non_event' | 'baseline_monsoon_non_event';
  date: string;
  corridor_node: string;
  source: string;
  product_version: string;
  spatial_resolution: string;
  grid_or_station_lat: number | null;
  grid_or_station_lon: number | null;
  timestamp_ist: string;
  window_anchor_type: string;
  rain_1h_mm: number | null;
  rain_3h_mm: number | null;
  rain_6h_mm: number | null;
  rain_24h_mm: number | null;
  rain_72h_mm: number | null;
  notes: string;
}

export interface HourlyCorridorRainRow {
  timestamp_ist: string;
  source: string;
  corridor_node: string;
  temporal_resolution: string;
  precipitation_mm: number | null;
  linked_record_id: string;
  linked_record_type: string;
}

export interface RainfallSourceInventoryRow {
  source: string;
  provider: string;
  coverage_or_product: string;
  temporal_resolution: string;
  spatial_resolution: string;
  access_url: string;
  fit_for_corridor: string;
  limitations: string;
  access_status_phase2: string;
  product_version: string;
  observations_downloaded: string;
  access_notes: string;
}

export interface AlternativeRouteInventoryRow {
  route: string;
  corridor_role: string;
  source_url: string;
  source_publication_date: string;
  evidence: string;
  confidence: string;
  limitations: string;
  route_id: string;
  osm_connectivity_verified: string;
  route_distance_km: string;
  est_freeflow_min: string;
  geometry_vertices: string;
  heavy_vehicle_suitability: string;
  monsoon_safety_rating: string;
  known_monsoon_closures_2023_2026: string;
}

export interface DataStore {
  events: LandslideEvent[];
  closures: RoadClosure[];
  locations: CorridorLocation[];
  segments: RoadSegment[];
  routes: AlternativeRoute[];
  rainfallWindows: RainfallEventWindowRow[];
  hourlyCorridorRain: HourlyCorridorRainRow[];
  imdDailyMonsoonBaseline: {
    date: string;
    year: number;
    month: number;
    rain_mm: number;
  }[];
  monthlyHistoricalBaseline: {
    month: number;
    month_label: string;
    imd_mean_daily_mm: number | null;
    ifs_event_median_24h_mm: number | null;
    event_count: number;
  }[];
  rainfallSourceInventory: RainfallSourceInventoryRow[];
  alternativeRouteInventory: AlternativeRouteInventoryRow[];
  dataQualityNotes: {
    missing_coordinates_count: number;
    missing_closure_duration_count: number;
    total_events: number;
    total_closures: number;
    total_control_dates: number;
    total_hourly_observations: number;
    date_span: string;
  };
}

function toNum(v: string | undefined | null): number | null {
  if (v === undefined || v === null) return null;
  const t = String(v).trim();
  if (!t || ['na', 'nan', 'null', 'none'].includes(t.toLowerCase())) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function readCsv(filePath: string): Record<string, string>[] {
  const raw = fs.readFileSync(filePath, 'utf-8');
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
}

function classifyEventCategory(eventType: string): string {
  const t = eventType.toLowerCase();
  if (t.includes('bridge') || t.includes('culvert') || t.includes('retaining wall')) {
    return 'Structural / Bridge / Retaining Wall';
  }
  if (t.includes('subsidence') || t.includes('crack') || t.includes('washout')) {
    return 'Road Subsidence / Washout';
  }
  if (t.includes('tree fall')) {
    return 'Tree Fall / Wind-Rain Blockage';
  }
  if (t.includes('boulder')) {
    return 'Rockfall / Boulder Fall';
  }
  if (t.includes('debris') || t.includes('mudslide') || t.includes('slush')) {
    return 'Debris Flow / Mudslide';
  }
  return 'Hillside Landslide';
}

function haversineDistSq(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = lat1 - lat2;
  const dLon = (lon1 - lon2) * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return dLat * dLat + dLon * dLon;
}

function sliceLineBetween(
  coords: [number, number][],
  startLat: number,
  startLon: number,
  endLat: number,
  endLon: number
): [number, number][] {
  if (coords.length < 2) return [[startLon, startLat], [endLon, endLat]];
  let bestStartIdx = 0;
  let bestStartD = Infinity;
  let bestEndIdx = coords.length - 1;
  let bestEndD = Infinity;

  for (let i = 0; i < coords.length; i++) {
    const [lon, lat] = coords[i];
    const dS = haversineDistSq(lon, lat, startLon, startLat);
    if (dS < bestStartD) {
      bestStartD = dS;
      bestStartIdx = i;
    }
    const dE = haversineDistSq(lon, lat, endLon, endLat);
    if (dE < bestEndD) {
      bestEndD = dE;
      bestEndIdx = i;
    }
  }

  const lo = Math.min(bestStartIdx, bestEndIdx);
  const hi = Math.max(bestStartIdx, bestEndIdx);
  if (hi - lo < 2) {
    return [[startLon, startLat], [endLon, endLat]];
  }
  return coords.slice(lo, hi + 1);
}

function downsampleCoords(coords: [number, number][], maxPoints = 450): [number, number][] {
  if (coords.length <= maxPoints) return coords;
  const step = Math.ceil(coords.length / maxPoints);
  const out: [number, number][] = [];
  for (let i = 0; i < coords.length; i += step) {
    out.push(coords[i]);
  }
  const last = coords[coords.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

function staticRiskLevel(score: number): RiskLevel {
  if (score < 22) return 'Low';
  if (score < 40) return 'Moderate';
  if (score < 58) return 'Elevated';
  if (score < 76) return 'High';
  return 'Very high';
}

let cachedStore: DataStore | null = null;

export function getDataStore(dataDir = path.resolve(process.cwd(), 'data')): DataStore {
  if (cachedStore) return cachedStore;

  const eventsRaw = readCsv(path.join(dataDir, 'historical_landslide_events.csv'));
  const closuresRaw = readCsv(path.join(dataDir, 'historical_road_closures.csv'));
  const coordsRaw = readCsv(path.join(dataDir, 'geographical_coordinates.csv'));
  const segmentsRaw = readCsv(path.join(dataDir, 'road_segments.csv'));
  const routeInvRaw = readCsv(path.join(dataDir, 'alternative_route_source_inventory.csv'));
  const rainInvRaw = readCsv(path.join(dataDir, 'rainfall_data_source_inventory.csv'));
  const rainWinRaw = readCsv(path.join(dataDir, 'historical_rainfall_event_windows.csv'));
  const hourlyRaw = readCsv(path.join(dataDir, 'historical_rainfall_hourly_corridor.csv'));

  const geojson = JSON.parse(
    fs.readFileSync(path.join(dataDir, 'alternative_routes_geometry.geojson'), 'utf-8')
  ) as {
    type: 'FeatureCollection';
    features: {
      type: 'Feature';
      properties: Record<string, unknown>;
      geometry: { type: 'LineString'; coordinates: [number, number][] };
    }[];
  };

  const events: LandslideEvent[] = eventsRaw.map((r) => {
    const d = r.event_date || '';
    return {
      event_id: r.event_id,
      event_date: d,
      year: Number(d.slice(0, 4)) || 0,
      month: Number(d.slice(5, 7)) || 0,
      event_time_local: r.event_time_local || '',
      location: r.location,
      latitude: toNum(r.latitude),
      longitude: toNum(r.longitude),
      event_type: r.event_type,
      event_category: classifyEventCategory(r.event_type || ''),
      reported_cause: r.reported_cause,
      severity: r.severity,
      road_blockage: r.road_blockage,
      closure_type: r.closure_type,
      confirmed_duration_hours: toNum(r.confirmed_duration_hours),
      rain_1h_mm: toNum(r.rain_1h_mm),
      rain_3h_mm: toNum(r.rain_3h_mm),
      rain_6h_mm: toNum(r.rain_6h_mm),
      rain_24h_mm: toNum(r.rain_24h_mm),
      rain_72h_mm: toNum(r.rain_72h_mm),
      road_segment_id: r.road_segment_id,
      feature_id: r.feature_id,
      source_url: r.source_url,
      confidence: r.confidence,
      notes: r.notes,
    };
  });

  const closures: RoadClosure[] = closuresRaw.map((r) => ({
    closure_id: r.closure_id,
    road: r.road,
    location_or_km: r.location_or_km,
    event_id: r.event_id,
    closure_start_local: r.closure_start_local,
    reopening_time_local: r.reopening_time_local,
    closure_duration: r.closure_duration,
    closure_type: r.closure_type,
    confirmed_duration_hours: toNum(r.confirmed_duration_hours),
    reopening_conflict_status: r.reopening_conflict_status,
    road_segment_id: r.road_segment_id,
    confidence: r.confidence,
    source_url: r.source_url,
    notes: r.notes,
  }));

  const locations: CorridorLocation[] = [
    {
      feature_id: 'LOC-000-DDN',
      name: 'Dehradun Clock Tower (SH-01 Origin)',
      latitude: 30.324465,
      longitude: 78.041914,
      road_segment_id: 'SEG-SH01-01',
      coordinate_status: 'verified_osm_on_road',
      est_pwd_chainage_km: 5.1,
      is_origin_candidate: true,
      is_destination_candidate: true,
      notes: 'Primary Dehradun corridor anchor in road_segments.csv and OSRM geometries.',
    },
    ...coordsRaw.map((r) => {
      const fid = r.feature_id;
      const name = r.feature_name;
      const isMajorHub = [
        'LOC-008',
        'LOC-009',
        'LOC-011',
        'LOC-013',
        'LOC-014',
        'LOC-016',
        'LOC-017',
        'LOC-018',
        'LOC-021',
      ].includes(fid);
      return {
        feature_id: fid,
        name,
        latitude: toNum(r.latitude),
        longitude: toNum(r.longitude),
        road_segment_id: r.road_segment_id,
        coordinate_status: r.coordinate_status,
        est_pwd_chainage_km: toNum(r.est_pwd_chainage_km),
        is_origin_candidate: isMajorHub,
        is_destination_candidate: isMajorHub,
        notes: r.notes,
      };
    }),
  ];

  const mainRouteFeat = geojson.features.find(
    (f) => f.properties.route_id === 'RT-MAIN-SH01'
  );
  const mainCoords = mainRouteFeat ? mainRouteFeat.geometry.coordinates : [];

  const routeInvById = new Map<string, AlternativeRouteInventoryRow>();
  for (const r of routeInvRaw) {
    if (r.route_id.includes('RT-ALT-KEMPTY-NH507')) {
      routeInvById.set('RT-ALT-KEMPTY-NH507', r as unknown as AlternativeRouteInventoryRow);
      routeInvById.set('RT-ALT-KEMPTY-CHADOGI', r as unknown as AlternativeRouteInventoryRow);
    } else {
      routeInvById.set(r.route_id, r as unknown as AlternativeRouteInventoryRow);
    }
  }

  const routes: AlternativeRoute[] = geojson.features.map((feat) => {
    const props = feat.properties;
    const routeId = String(props.route_id);
    const inv = routeInvById.get(routeId);

    const segmentIdsByRoute: Record<string, string[]> = {
      'RT-MAIN-SH01': [
        'SEG-SH01-01',
        'SEG-SH01-02',
        'SEG-SH01-03',
        'SEG-SH01-04',
        'SEG-SH01-05',
        'SEG-SH01-06',
        'SEG-SH01-07',
      ],
      'RT-ALT-KIMADI': ['SEG-ALT-KIMADI'],
      'RT-ALT-KEMPTY-NH507': ['SEG-ALT-KEMPTY-NH507'],
      'RT-ALT-KEMPTY-CHADOGI': ['SEG-ALT-KEMPTY-CHADOGI'],
      'RT-CAND-SAHASTRADHARA': ['SEG-CAND-SAHASTRADHARA'],
    };

    return {
      route_id: routeId,
      name: String(props.name),
      corridor_role: String(props.corridor_role),
      osm_connectivity_verified: Boolean(props.osm_connectivity_verified),
      distance_km: Number(props.distance_km),
      est_freeflow_min: Number(props.est_freeflow_min),
      num_vertices: Number(props.num_vertices),
      monsoon_safety_rating: String(props.monsoon_safety_rating),
      heavy_vehicle_suitability:
        routeId === 'RT-MAIN-SH01'
          ? 'conditional_monsoon_restrictions (heavy vehicles periodically banned at Galogi/PWB)'
          : inv?.heavy_vehicle_suitability || 'unverified',
      known_monsoon_closures_2023_2026:
        routeId === 'RT-MAIN-SH01'
          ? '33 documented SH-01 closures across 2023–2026 (primarily Galogi & Pani Wala Bend)'
          : inv?.known_monsoon_closures_2023_2026 || 'Not systematically cataloged',
      limitations:
        routeId === 'RT-MAIN-SH01'
          ? 'Primary corridor with recurring monsoon slides at SEG-SH01-04 (Pani Wala Bend–Galogi) and Bailey bridge restriction at Shiv Mandir.'
          : inv?.limitations || '',
      road_sequence: String(props.road_sequence),
      geometry: {
        type: 'LineString',
        coordinates: downsampleCoords(feat.geometry.coordinates, 500),
      },
      segment_ids: segmentIdsByRoute[routeId] || [],
    };
  });

  // Structural vulnerability priors grounded strictly in PWD / OSM documented conditions
  const vulnerabilityBySegment: Record<string, number> = {
    'SEG-SH01-01': 18,
    'SEG-SH01-02': 24,
    'SEG-SH01-03': 62, // Shiv Mandir Bailey bridge + km 19 + PWB approach
    'SEG-SH01-04': 88, // Pani Wala Bend active subsidence + Kolukhet + Galogi Slide Zone
    'SEG-SH01-05': 54, // Galogi Power House + Hanuman Temple steep rock cut
    'SEG-SH01-06': 52, // Bhatta + Barlowganj + JP Bend / Masonic Lodge
    'SEG-SH01-07': 32, // Kincraig to Library Chowk
    'SEG-SH01-CORR': 65,
    'SEG-ALT-KIMADI': 85, // PWD Project 81: 22/24 km single-lane, very poor surface, no crash barriers
    'SEG-ALT-KEMPTY-NH507': 58, // Highway-class, but active slide zones at Kempty, Dimta Band, Sarigad, Juddo
    'SEG-ALT-KEMPTY-CHADOGI': 64, // Unverified local Tehri/Jaunpur Chadogi link + NH-707A/507 slides
    'SEG-CAND-SAHASTRADHARA': 92, // PWD Project 17: 7.0/8.7 km unmetalled kuchha + flash-flood washout
  };

  // Alternative route known closures count from alternative_route_source_inventory.csv
  const altClosureCounts: Record<string, number> = {
    'SEG-ALT-KIMADI': 8, // 2023-07-05, 2023-07-29, 2024-08-01, 2024-08-25, 2025-09-16, 2026-07-01, 2026-07-21..23, 2026-07-28/Aug
    'SEG-ALT-KEMPTY-NH507': 7, // 2024-08-27, 2025-09, 2026-02-12, 2026-05-27, 2026-07-13..16, 2026-07-28, 2026-08-20
    'SEG-ALT-KEMPTY-CHADOGI': 7,
    'SEG-CAND-SAHASTRADHARA': 3, // 2023-08-07, 2025-09-16, 2026-07-28
  };

  const segments: RoadSegment[] = segmentsRaw.map((r) => {
    const sid = r.road_segment_id;
    const sLat = Number(r.start_lat);
    const sLon = Number(r.start_lon);
    const eLat = Number(r.end_lat);
    const eLon = Number(r.end_lon);
    const lengthKm = Number(r.length_km);

    const segEvents = events.filter((e) => e.road_segment_id === sid);
    const segClosures = closures.filter((c) => c.road_segment_id === sid);
    const fullClosures = segClosures.filter((c) => c.closure_type === 'full_closure');
    const durations = segClosures
      .map((c) => c.confirmed_duration_hours)
      .filter((d): d is number => d !== null)
      .sort((a, b) => a - b);

    const medianDur =
      durations.length > 0 ? durations[Math.floor(durations.length / 2)] : null;
    const maxDur = durations.length > 0 ? durations[durations.length - 1] : null;

    // Derive geometry from OSRM LineString where available
    let geomCoords: [number, number][] = [
      [sLon, sLat],
      [eLon, eLat],
    ];
    if (sid.startsWith('SEG-SH01-0') && mainCoords.length > 0) {
      geomCoords = downsampleCoords(sliceLineBetween(mainCoords, sLat, sLon, eLat, eLon), 120);
    } else if (sid === 'SEG-SH01-CORR' && mainCoords.length > 0) {
      geomCoords = downsampleCoords(mainCoords, 200);
    } else if (sid === 'SEG-ALT-KIMADI') {
      const rt = routes.find((x) => x.route_id === 'RT-ALT-KIMADI');
      if (rt) geomCoords = rt.geometry.coordinates;
    } else if (sid === 'SEG-ALT-KEMPTY-NH507') {
      const rt = routes.find((x) => x.route_id === 'RT-ALT-KEMPTY-NH507');
      if (rt) geomCoords = rt.geometry.coordinates;
    } else if (sid === 'SEG-ALT-KEMPTY-CHADOGI') {
      const rt = routes.find((x) => x.route_id === 'RT-ALT-KEMPTY-CHADOGI');
      if (rt) geomCoords = rt.geometry.coordinates;
    } else if (sid === 'SEG-CAND-SAHASTRADHARA') {
      const rt = routes.find((x) => x.route_id === 'SEG-CAND-SAHASTRADHARA' || x.route_id === 'RT-CAND-SAHASTRADHARA');
      if (rt) geomCoords = rt.geometry.coordinates;
    }

    // Transparent susceptibility & disruption scoring grounded in observed density + documented inventory
    const effectiveEvents =
      segEvents.length > 0
        ? segEvents.length
        : Math.max(0, Math.round((altClosureCounts[sid] || 0) * 0.75));
    const effectiveClosures =
      segClosures.length > 0 ? segClosures.length : altClosureCounts[sid] || 0;

    // Events per km normalized against corridor peak (SEG-SH01-04 = 20 / 4.0km = 5.0 events/km)
    const density = effectiveEvents / Math.max(lengthKm, 1);
    const susceptibility_score = Math.min(
      100,
      Math.round((Math.log1p(density * 2.2) / Math.log1p(5.0 * 2.2)) * 85 + (effectiveEvents > 0 ? 10 : 4))
    );

    const closureDensity = effectiveClosures / Math.max(lengthKm, 1);
    const disruption_score = Math.min(
      100,
      Math.round((Math.log1p(closureDensity * 2.2) / Math.log1p(4.75 * 2.2)) * 82 + (fullClosures.length > 0 ? 12 : 4))
    );

    const vulnerability_score = vulnerabilityBySegment[sid] ?? 40;

    // Static baseline (without weather component: normalized across 35% + 20% + 15% = 70%)
    const baseline_static_score = Math.round(
      (susceptibility_score * 0.35 + disruption_score * 0.2 + vulnerability_score * 0.15) / 0.7
    );

    return {
      road_segment_id: sid,
      road_or_route: r.road_or_route,
      segment_name: r.segment_name,
      start_lat: sLat,
      start_lon: sLon,
      end_lat: eLat,
      end_lon: eLon,
      est_pwd_km_start: toNum(r.est_pwd_km_start),
      est_pwd_km_end: toNum(r.est_pwd_km_end),
      length_km: lengthKm,
      osm_road_names_and_notes: r.osm_road_names_and_notes,
      primary_rainfall_node: r.primary_rainfall_node,
      landslide_count: segEvents.length,
      closure_count: segClosures.length || (altClosureCounts[sid] ? altClosureCounts[sid] : 0),
      full_closure_count: fullClosures.length,
      confirmed_closures_with_duration: durations.length,
      median_closure_duration_hours: medianDur,
      max_closure_duration_hours: maxDur,
      susceptibility_score,
      disruption_score,
      vulnerability_score,
      baseline_static_score,
      baseline_risk_level: staticRiskLevel(baseline_static_score),
      geometry_coords: geomCoords,
    };
  });

  const rainfallWindows: RainfallEventWindowRow[] = rainWinRaw.map((r) => ({
    record_id: r.record_id,
    record_type: r.record_type as RainfallEventWindowRow['record_type'],
    date: r.date,
    corridor_node: r.corridor_node,
    source: r.source,
    product_version: r.product_version,
    spatial_resolution: r.spatial_resolution,
    grid_or_station_lat: toNum(r.grid_or_station_lat),
    grid_or_station_lon: toNum(r.grid_or_station_lon),
    timestamp_ist: r.timestamp_ist,
    window_anchor_type: r.window_anchor_type,
    rain_1h_mm: toNum(r.rain_1h_mm),
    rain_3h_mm: toNum(r.rain_3h_mm),
    rain_6h_mm: toNum(r.rain_6h_mm),
    rain_24h_mm: toNum(r.rain_24h_mm),
    rain_72h_mm: toNum(r.rain_72h_mm),
    notes: r.notes,
  }));

  const hourlyCorridorRain: HourlyCorridorRainRow[] = hourlyRaw.map((r) => ({
    timestamp_ist: r.timestamp_ist,
    source: r.source,
    corridor_node: r.corridor_node,
    temporal_resolution: r.temporal_resolution,
    precipitation_mm: toNum(r.precipitation_mm),
    linked_record_id: r.linked_record_id,
    linked_record_type: r.linked_record_type,
  }));

  // Extract IMD WMO 42111 daily monsoon baseline observations (534 daily observations, Jun-Oct)
  const imdDailyMonsoonBaseline = hourlyCorridorRain
    .filter(
      (r) =>
        (r.temporal_resolution === 'daily_24h_ending_0300UTC' ||
          r.temporal_resolution === 'daily') &&
        r.precipitation_mm !== null
    )
    .map((r) => {
      const date = r.timestamp_ist.slice(0, 10);
      return {
        date,
        year: Number(date.slice(0, 4)),
        month: Number(date.slice(5, 7)),
        rain_mm: r.precipitation_mm as number,
      };
    });

  const monthNames = [
    '',
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  const monthlyHistoricalBaseline = Array.from({ length: 12 }, (_, idx) => {
    const m = idx + 1;
    const imdObs = imdDailyMonsoonBaseline.filter((d) => d.month === m).map((d) => d.rain_mm);
    const evMonth = events.filter((e) => e.month === m);
    const ifsRains = evMonth
      .map((e) => e.rain_24h_mm)
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);

    return {
      month: m,
      month_label: monthNames[m],
      imd_mean_daily_mm:
        imdObs.length > 0
          ? Number((imdObs.reduce((a, b) => a + b, 0) / imdObs.length).toFixed(2))
          : null,
      ifs_event_median_24h_mm:
        ifsRains.length > 0 ? ifsRains[Math.floor(ifsRains.length / 2)] : null,
      event_count: evMonth.length,
    };
  });

  const allDates = events.map((e) => e.event_date).sort();
  const distinctControls = new Set(
    rainfallWindows
      .filter((w) => w.record_type !== 'landslide_or_disruption_event')
      .map((w) => w.record_id)
  );

  cachedStore = {
    events,
    closures,
    locations,
    segments,
    routes,
    rainfallWindows,
    hourlyCorridorRain,
    imdDailyMonsoonBaseline,
    monthlyHistoricalBaseline,
    rainfallSourceInventory: rainInvRaw as unknown as RainfallSourceInventoryRow[],
    alternativeRouteInventory: routeInvRaw as unknown as AlternativeRouteInventoryRow[],
    dataQualityNotes: {
      missing_coordinates_count: coordsRaw.filter((c) => !toNum(c.latitude)).length,
      missing_closure_duration_count: closures.filter((c) => c.confirmed_duration_hours === null).length,
      total_events: events.length,
      total_closures: closures.length,
      total_control_dates: distinctControls.size,
      total_hourly_observations: hourlyCorridorRain.length,
      date_span: `${allDates[0] || '2023-07-01'} to ${allDates[allDates.length - 1] || '2026-10-07'}`,
    },
  };

  return cachedStore;
}
