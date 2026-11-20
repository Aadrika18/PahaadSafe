import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type {
  AlternativeRoute,
  LandslideEvent,
  RoadClosure,
  RoadSegment,
  RiskLevel,
} from '../types/pahaadsafe';
import { getRiskStyle } from '../lib/riskStyles';

export interface MapLayerToggles {
  mainCorridor: boolean;
  altRoutes: boolean;
  landslides: boolean;
  closures: boolean;
  segmentBoundaries: boolean;
  rainfallNodes: boolean;
}

interface CorridorMapProps {
  segments: (RoadSegment & {
    today_rain_24h_mm?: number | null;
    today_rain_72h_mm?: number | null;
    override_risk_level?: RiskLevel;
    override_score?: number | null;
  })[];
  routes: AlternativeRoute[];
  events?: LandslideEvent[];
  closures?: RoadClosure[];
  layers?: MapLayerToggles;
  selectedSegmentId?: string | null;
  selectedRouteId?: string | null;
  onSelectSegment?: (segmentId: string) => void;
  heightClass?: string;
}

const DEFAULT_LAYERS: MapLayerToggles = {
  mainCorridor: true,
  altRoutes: true,
  landslides: true,
  closures: false,
  segmentBoundaries: true,
  rainfallNodes: true,
};

const RAINFALL_NODES_META = [
  {
    node_id: 'CORR_LOWER_SHIVMANDIR',
    name: 'Lower Zone (Shiv Mandir / Kuthal Gate)',
    lat: 30.4124,
    lon: 78.0805,
  },
  {
    node_id: 'CORR_MID_GALOGI',
    name: 'Mid Zone (Kolukhet / Galogi Slide Zone)',
    lat: 30.4225,
    lon: 78.0724,
  },
  {
    node_id: 'CORR_UPPER_JPBEND',
    name: 'Upper Zone (JP Bend / Mussoorie Ridge)',
    lat: 30.4491,
    lon: 78.0821,
  },
];

export function CorridorMap({
  segments,
  routes,
  events = [],
  closures = [],
  layers = DEFAULT_LAYERS,
  selectedSegmentId = null,
  selectedRouteId = null,
  onSelectSegment,
  heightClass = 'h-[480px]',
}: CorridorMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasFittedBounds = useRef(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [30.41, 78.07],
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      hasFittedBounds.current = false;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const boundsPts: L.LatLngExpression[] = [];

    // 1. Alternative routes (dashed or muted lines beneath main corridor)
    if (layers.altRoutes) {
      for (const rt of routes) {
        if (rt.route_id === 'RT-MAIN-SH01') continue;
        const latLngs: L.LatLngExpression[] = rt.geometry.coordinates.map(([lon, lat]) => [
          lat,
          lon,
        ]);
        const isSelected = selectedRouteId === rt.route_id;
        const color =
          rt.route_id === 'RT-ALT-KIMADI'
            ? '#B36B20'
            : rt.route_id === 'RT-CAND-SAHASTRADHARA'
              ? '#9B2C2C'
              : '#4E6578';

        const poly = L.polyline(latLngs, {
          color,
          weight: isSelected ? 5 : 3,
          opacity: isSelected ? 0.95 : 0.72,
          dashArray: rt.route_id === 'RT-CAND-SAHASTRADHARA' ? '4 6' : '7 5',
        });

        poly.bindPopup(
          `<div style="font-size:12px;line-height:1.4">
            <strong>${rt.route_id}</strong><br/>
            ${rt.name}<br/>
            <span style="color:#5C6760">Distance: ${rt.distance_km} km · OSRM free-flow: ${rt.est_freeflow_min} min</span><br/>
            <span style="color:#5C6760">Rating: ${rt.monsoon_safety_rating}</span>
          </div>`
        );
        poly.on('click', () => {
          const matchedSeg = segments.find((s) => rt.segment_ids.includes(s.road_segment_id));
          if (matchedSeg && onSelectSegment) {
            onSelectSegment(matchedSeg.road_segment_id);
          }
        });
        poly.addTo(group);
        if (isSelected) {
          latLngs.forEach((p) => boundsPts.push(p));
        }
      }
    }

    // 2. Main SH-01 corridor segments colored by risk classification
    if (layers.mainCorridor) {
      const sh01Segs = segments.filter((s) => s.road_segment_id.startsWith('SEG-SH01-0'));
      for (const seg of sh01Segs) {
        const latLngs: L.LatLngExpression[] = seg.geometry_coords.map(([lon, lat]) => [
          lat,
          lon,
        ]);
        const level = seg.override_risk_level ?? seg.baseline_risk_level;
        const st = getRiskStyle(level);
        const isSelected = selectedSegmentId === seg.road_segment_id;

        const poly = L.polyline(latLngs, {
          color: st.hex,
          weight: isSelected ? 8 : 5.5,
          opacity: 0.95,
        });

        poly.bindTooltip(
          `${seg.road_segment_id}: ${level} (${seg.override_score ?? seg.baseline_static_score}/100)`,
          { sticky: true }
        );
        poly.on('click', () => {
          if (onSelectSegment) onSelectSegment(seg.road_segment_id);
        });
        poly.addTo(group);
        latLngs.forEach((p) => boundsPts.push(p));

        if (layers.segmentBoundaries) {
          L.circleMarker([seg.start_lat, seg.start_lon], {
            radius: 4.5,
            color: '#172B21',
            weight: 1.5,
            fillColor: '#FFFFFF',
            fillOpacity: 1,
          })
            .bindTooltip(`Boundary: ${seg.road_segment_id} start`)
            .addTo(group);
        }
      }
    }

    // 3. Historical landslide markers
    if (layers.landslides) {
      for (const ev of events) {
        if (ev.latitude === null || ev.longitude === null) continue;
        const marker = L.circleMarker([ev.latitude, ev.longitude], {
          radius: 5.5,
          color: '#7D2020',
          weight: 1.2,
          fillColor: '#BD4B28',
          fillOpacity: 0.85,
        });
        marker.bindPopup(
          `<div style="font-size:12px;max-width:240px;line-height:1.4">
            <strong>${ev.event_id}</strong> (${ev.event_date})<br/>
            <span>${ev.location}</span><br/>
            <span style="color:#5C6760">Segment: ${ev.road_segment_id} · Type: ${ev.event_category}</span><br/>
            <span style="color:#5C6760">24h Rain (IFS): ${ev.rain_24h_mm ?? 'N/A'} mm · Closure: ${ev.closure_type}</span>
          </div>`
        );
        marker.addTo(group);
      }
    }

    // 4. Historical closure markers (linked via event coordinates)
    if (layers.closures) {
      const evById = new Map(events.map((e) => [e.event_id, e]));
      for (const cl of closures) {
        const ev = evById.get(cl.event_id);
        if (!ev || ev.latitude === null || ev.longitude === null) continue;
        const marker = L.circleMarker([ev.latitude + 0.0005, ev.longitude + 0.0005], {
          radius: 5,
          color: '#172B21',
          weight: 1.5,
          fillColor: '#A18427',
          fillOpacity: 0.9,
        });
        marker.bindPopup(
          `<div style="font-size:12px;max-width:240px;line-height:1.4">
            <strong>Closure ${cl.closure_id}</strong><br/>
            <span>${cl.location_or_km}</span><br/>
            <span style="color:#5C6760">Type: ${cl.closure_type} · Confirmed hrs: ${cl.confirmed_duration_hours ?? 'Unverified'}</span>
          </div>`
        );
        marker.addTo(group);
      }
    }

    // 5. Rainfall forecast / archive corridor nodes
    if (layers.rainfallNodes) {
      for (const node of RAINFALL_NODES_META) {
        const segForNode = segments.find((s) => s.primary_rainfall_node === node.node_id);
        const r24 = segForNode?.today_rain_24h_mm;
        const r72 = segForNode?.today_rain_72h_mm;
        const marker = L.circleMarker([node.lat, node.lon], {
          radius: 7,
          color: '#2B5B84',
          weight: 2,
          fillColor: '#E6F0F7',
          fillOpacity: 0.9,
        });
        marker.bindPopup(
          `<div style="font-size:12px;line-height:1.4">
            <strong>Weather Grid Node: ${node.node_id}</strong><br/>
            <span>${node.name}</span><br/>
            <span style="color:#5C6760">Today 24h forecast: ${r24 !== null && r24 !== undefined ? `${r24} mm` : 'Unavailable'}</span><br/>
            <span style="color:#5C6760">72h rolling: ${r72 !== null && r72 !== undefined ? `${r72} mm` : 'Unavailable'}</span>
          </div>`
        );
        marker.addTo(group);
      }
    }

    if (!hasFittedBounds.current && boundsPts.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPts), { padding: [24, 24] });
      hasFittedBounds.current = true;
    }
  }, [segments, routes, events, closures, layers, selectedSegmentId, selectedRouteId, onSelectSegment]);

  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-[#E2E6E1] bg-white">
      <div ref={containerRef} className={`w-full ${heightClass}`} />
    </div>
  );
}
