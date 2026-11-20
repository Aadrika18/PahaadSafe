import { useEffect, useState } from 'react';
import { apiGet } from '../lib/api';
import { CorridorMap, type MapLayerToggles } from '../components/CorridorMap';
import { RiskLabel } from '../components/RiskLabel';
import { formatMm } from '../lib/riskStyles';
import type {
  AlternativeRoute,
  LandslideEvent,
  RoadClosure,
  RoadSegment,
} from '../types/pahaadsafe';

interface SegmentsPayload {
  segments: (RoadSegment & {
    today_rain_24h_mm: number | null;
    today_rain_72h_mm: number | null;
  })[];
  events: LandslideEvent[];
  closures: RoadClosure[];
  routes: AlternativeRoute[];
  weather_retrieved_at_utc: string | null;
  weather_status: string;
}

export function RiskMapSection() {
  const [data, setData] = useState<SegmentsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string>('SEG-SH01-04');
  const [layers, setLayers] = useState<MapLayerToggles>({
    mainCorridor: true,
    altRoutes: true,
    landslides: true,
    closures: true,
    segmentBoundaries: true,
    rainfallNodes: true,
  });

  useEffect(() => {
    apiGet<SegmentsPayload>('/api/segments')
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load geospatial layers'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-[520px] rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-sm text-[#7D2020]">
        Unable to load geospatial map data: {error}
      </div>
    );
  }

  const selectedSeg =
    data.segments.find((s) => s.road_segment_id === selectedSegmentId) || data.segments[0];
  const unmappedCoordsCount = data.events.filter(
    (e) => e.latitude === null || e.longitude === null
  ).length;

  const toggleLayer = (key: keyof MapLayerToggles) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Layer Toggles + Legend */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#172B21]">
              Interactive Geospatial Corridor Risk Map
            </h2>
            <p className="text-xs text-[#5C6760]">
              Click any road segment polyline to inspect historical landslides, closures, rainfall exposure, and terrain vulnerability.
              {unmappedCoordsCount > 0 &&
                ` (${unmappedCoordsCount} events lack verified pinpoint coordinates and are linked at segment level only.)`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {(
              [
                ['mainCorridor', 'Main SH-01'],
                ['altRoutes', 'Alternative Routes'],
                ['landslides', 'Landslides'],
                ['closures', 'Closures'],
                ['segmentBoundaries', 'Boundaries'],
                ['rainfallNodes', 'Rainfall Nodes'],
              ] as [keyof MapLayerToggles, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => toggleLayer(key)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  layers[key]
                    ? 'border-[#496B59] bg-[#EEF4F0] text-[#172B21]'
                    : 'border-[#D2D7D3] bg-white text-[#5C6760] hover:bg-[#F7F8F6]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Accessible Map Risk Legend */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#EEF1ED] text-xs text-[#5C6760]">
          <span className="font-medium text-[#172B21]">Segment Risk Legend:</span>
          <RiskLabel level="Low" compact />
          <RiskLabel level="Moderate" compact />
          <RiskLabel level="Elevated" compact />
          <RiskLabel level="High" compact />
          <RiskLabel level="Very high" compact />
          <RiskLabel level="Unknown" compact />
        </div>
      </div>

      {/* Map + Segment Inspector Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
        <div className="lg:col-span-2">
          <CorridorMap
            segments={data.segments}
            routes={data.routes}
            events={data.events}
            closures={data.closures}
            layers={layers}
            selectedSegmentId={selectedSegmentId}
            onSelectSegment={setSelectedSegmentId}
            heightClass="h-[540px]"
          />
        </div>

        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
          <div className="space-y-1">
            <label className="block text-xs text-[#5C6760]">Select Road Segment</label>
            <select
              value={selectedSegmentId}
              onChange={(e) => setSelectedSegmentId(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5 text-xs font-mono-tabular text-[#172B21]"
            >
              {data.segments.map((s) => (
                <option key={s.road_segment_id} value={s.road_segment_id}>
                  {s.road_segment_id} — {s.segment_name.slice(0, 40)}
                </option>
              ))}
            </select>
          </div>

          {selectedSeg && (
            <div className="space-y-3 pt-2 border-t border-[#EEF1ED]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono-tabular text-[#5C6760]">
                    {selectedSeg.road_segment_id} · {selectedSeg.length_km} km
                  </div>
                  <h3 className="text-sm font-semibold text-[#172B21] mt-0.5">
                    {selectedSeg.segment_name}
                  </h3>
                </div>
                <RiskLabel
                  level={selectedSeg.baseline_risk_level}
                  score={selectedSeg.baseline_static_score}
                />
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#EEF1ED]">
                <div>
                  <dt className="text-[#5C6760]">Historical Landslides</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {selectedSeg.landslide_count}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C6760]">Historical Closures</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {selectedSeg.closure_count}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C6760]">Today 24h Rainfall</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {formatMm(selectedSeg.today_rain_24h_mm)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C6760]">72h Rolling Rainfall</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {formatMm(selectedSeg.today_rain_72h_mm)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C6760]">Terrain Vulnerability</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {selectedSeg.vulnerability_score}/100
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C6760]">Static Risk Score</dt>
                  <dd className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                    {selectedSeg.baseline_static_score}/100
                  </dd>
                </div>
              </dl>

              <div className="pt-2 border-t border-[#EEF1ED] text-xs space-y-1.5 text-[#5C6760]">
                <div>
                  <strong className="text-[#172B21]">Road / Notes:</strong>{' '}
                  {selectedSeg.osm_road_names_and_notes}
                </div>
                <div>
                  <strong className="text-[#172B21]">Data Source:</strong>{' '}
                  road_segments.csv + OSRM/OSM + Open-Meteo ({selectedSeg.primary_rainfall_node})
                </div>
                <div>
                  <strong className="text-[#172B21]">Weather Timestamp (UTC):</strong>{' '}
                  <span className="font-mono-tabular">
                    {data.weather_retrieved_at_utc || 'Unavailable'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
