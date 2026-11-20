import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiGet, apiPost } from '../lib/api';
import { formatMm, formatScore } from '../lib/riskStyles';
import { RiskLabel } from '../components/RiskLabel';
import { CorridorMap } from '../components/CorridorMap';
import type {
  AlternativeRoute,
  RoadSegment,
  SimulationResponse,
  VehicleType,
} from '../types/pahaadsafe';

export function SimulatorSection() {
  const [routes, setRoutes] = useState<AlternativeRoute[]>([]);
  const [segments, setSegments] = useState<RoadSegment[]>([]);

  const [routeId, setRouteId] = useState('RT-MAIN-SH01');
  const [rainIncreasePct, setRainIncreasePct] = useState(120);
  const [rainDurationHrs, setRainDurationHrs] = useState(8);
  const [antecedent72h, setAntecedent72h] = useState(65);
  const [departureHour, setDepartureHour] = useState(8);
  const [vehicleType, setVehicleType] = useState<VehicleType>('light_car');
  const [closedSegIds, setClosedSegIds] = useState<string[]>([]);

  const [sim, setSim] = useState<SimulationResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ segments: RoadSegment[]; routes: AlternativeRoute[] }>('/api/segments?live=false')
      .then((d) => {
        setSegments(d.segments);
        setRoutes(d.routes);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load simulator setup'));
  }, []);

  const runSimulation = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiPost<SimulationResponse>('/api/simulate', {
        route_id: routeId,
        rainfall_increase_pct: rainIncreasePct,
        rainfall_duration_hours: rainDurationHrs,
        antecedent_rain_72h_mm: antecedent72h,
        closed_segment_ids: closedSegIds,
        departure_hour: departureHour,
        vehicle_type: vehicleType,
      });
      setSim(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Simulation failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (segments.length > 0 && !sim) {
      runSimulation();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [segments]);

  const toggleClosedSeg = (sid: string) => {
    setClosedSegIds((prev) =>
      prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]
    );
  };

  const sh01Segments = segments.filter((s) => s.road_segment_id.startsWith('SEG-SH01-0'));

  // Map overlay showing simulated segment colors
  const mapSegments = segments.map((seg) => {
    const matched = sim?.simulated.segment_assessments.find(
      (s) => s.road_segment_id === seg.road_segment_id
    );
    if (!matched) return seg;
    return {
      ...seg,
      override_risk_level: matched.risk_level,
      override_score: matched.overall_score,
    };
  });

  const beforeAfterChart = sim
    ? sim.baseline.contributions.map((b, i) => ({
        factor: b.factor,
        Baseline: b.weighted_contribution ?? 0,
        Hypothetical: sim.simulated.contributions[i]?.weighted_contribution ?? 0,
      }))
    : [];

  return (
    <div className="space-y-6">
      {/* Hypothetical Warning Banner */}
      <div className="rounded-lg border border-[#E6C69C] bg-[#FCF2E6] p-4 text-xs text-[#8C5012]">
        <div className="font-semibold text-sm">
          HYPOTHETICAL SCENARIO SIMULATOR — NOT AN ACTUAL FORECAST OR LIVE ROAD STATUS
        </div>
        <p className="mt-0.5">
          Adjust hypothetical storm intensification, antecedent saturation, departure hour, and segment closures below to stress-test route classifications. Outputs do not represent real-time conditions.
        </p>
      </div>

      {/* Controls + Results Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
          <h3 className="text-sm font-semibold text-[#172B21]">
            Hypothetical Stress Parameters
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-[#172B21] mb-1">
                Target Route
              </label>
              <select
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5"
              >
                {routes.map((rt) => (
                  <option key={rt.route_id} value={rt.route_id}>
                    {rt.route_id} ({rt.distance_km} km)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex justify-between font-medium text-[#172B21] mb-1">
                <span>Rainfall Increase</span>
                <span className="font-mono-tabular">+{rainIncreasePct}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={300}
                step={10}
                value={rainIncreasePct}
                onChange={(e) => setRainIncreasePct(Number(e.target.value))}
                className="w-full accent-[#496B59]"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-[#172B21] mb-1">
                <span>Storm Duration</span>
                <span className="font-mono-tabular">{rainDurationHrs} hrs</span>
              </div>
              <input
                type="range"
                min={0}
                max={24}
                step={1}
                value={rainDurationHrs}
                onChange={(e) => setRainDurationHrs(Number(e.target.value))}
                className="w-full accent-[#496B59]"
              />
            </div>

            <div>
              <div className="flex justify-between font-medium text-[#172B21] mb-1">
                <span>Antecedent 72h Rainfall</span>
                <span className="font-mono-tabular">{antecedent72h} mm</span>
              </div>
              <input
                type="range"
                min={0}
                max={200}
                step={5}
                value={antecedent72h}
                onChange={(e) => setAntecedent72h(Number(e.target.value))}
                className="w-full accent-[#496B59]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-medium text-[#172B21] mb-1">
                  Departure Hour
                </label>
                <select
                  value={departureHour}
                  onChange={(e) => setDepartureHour(Number(e.target.value))}
                  className="w-full rounded-md border border-[#D2D7D3] bg-white px-2 py-1.5 font-mono-tabular"
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <option key={h} value={h}>
                      {String(h).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#172B21] mb-1">
                  Vehicle
                </label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full rounded-md border border-[#D2D7D3] bg-white px-2 py-1.5"
                >
                  <option value="light_car">Light Car</option>
                  <option value="heavy_vehicle">Heavy Vehicle</option>
                  <option value="two_wheeler">Two-Wheeler</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-[#EEF1ED]">
              <div className="font-medium text-[#172B21] mb-1.5">
                Simulate Confirmed Segment Closure
              </div>
              <div className="space-y-1 max-h-36 overflow-y-auto">
                {sh01Segments.map((s) => (
                  <label key={s.road_segment_id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={closedSegIds.includes(s.road_segment_id)}
                      onChange={() => toggleClosedSeg(s.road_segment_id)}
                      className="accent-[#9B2C2C]"
                    />
                    <span className="font-mono-tabular text-[#172B21]">
                      {s.road_segment_id}
                    </span>
                    <span className="text-[11px] text-[#5C6760] truncate">
                      {s.segment_name}
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={runSimulation}
              disabled={loading}
              className="w-full rounded-md bg-[#496B59] px-4 py-2 text-sm font-medium text-white hover:bg-[#3B5748] disabled:opacity-60 transition-colors"
            >
              {loading ? 'Running Simulation...' : 'Run Hypothetical Simulation'}
            </button>
          </div>
        </div>

        {/* Before & After Output */}
        <div className="lg:col-span-2 space-y-5">
          {error && (
            <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-3 text-xs text-[#7D2020]">
              {error}
            </div>
          )}

          {sim && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-lg border border-[#E2E6E1] bg-white p-4 space-y-2">
                  <div className="text-xs text-[#5C6760]">Baseline Reference (Today)</div>
                  <div className="flex items-center justify-between">
                    <span className="text-xl font-semibold font-mono-tabular text-[#172B21]">
                      {formatScore(sim.baseline.overall_score)}
                    </span>
                    <RiskLabel level={sim.baseline.risk_level} compact />
                  </div>
                  <div className="text-xs text-[#5C6760]">
                    24h Rain: <span className="font-mono-tabular">{formatMm(sim.baseline.forecast_rain_24h_mm)}</span> · 72h:{' '}
                    <span className="font-mono-tabular">{formatMm(sim.baseline.forecast_rain_72h_mm)}</span>
                  </div>
                </div>

                <div className="rounded-lg border border-[#E6C69C] bg-[#FFFDF9] p-4 space-y-2">
                  <div className="text-xs font-medium text-[#8C5012]">
                    Hypothetical Outcome ({sim.deltas.score_delta !== null && sim.deltas.score_delta >= 0 ? `+${sim.deltas.score_delta}` : sim.deltas.score_delta} pts)
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xl font-semibold font-mono-tabular text-[#172B21]">
                      {formatScore(sim.simulated.overall_score)}
                    </span>
                    <RiskLabel level={sim.simulated.risk_level} compact />
                  </div>
                  <div className="text-xs text-[#5C6760]">
                    24h Rain: <span className="font-mono-tabular">{formatMm(sim.simulated.forecast_rain_24h_mm)}</span> · 72h:{' '}
                    <span className="font-mono-tabular">{formatMm(sim.simulated.forecast_rain_72h_mm)}</span>
                  </div>
                  {sim.simulated.hard_restricted && (
                    <div className="text-[11px] font-medium text-[#9B2C2C]">
                      Hard Restriction Active: {sim.simulated.restriction_reasons[0]}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
                <h3 className="text-sm font-semibold text-[#172B21] mb-2">
                  Before vs. After Weighted Contribution Comparison
                </h3>
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={beforeAfterChart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                      <XAxis dataKey="factor" tick={{ fontSize: 10, fill: '#5C6760' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#5C6760' }} />
                      <Tooltip />
                      <Bar dataKey="Baseline" fill="#8FA398" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Hypothetical" fill="#B36B20" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E6E1] bg-white p-4 space-y-2">
                <div className="text-xs font-semibold text-[#172B21]">
                  Simulated Segment Risk Map (Hypothetical Stress State)
                </div>
                <CorridorMap
                  segments={mapSegments}
                  routes={routes}
                  layers={{
                    mainCorridor: true,
                    altRoutes: true,
                    landslides: false,
                    closures: false,
                    segmentBoundaries: true,
                    rainfallNodes: false,
                  }}
                  selectedRouteId={routeId}
                  heightClass="h-64"
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
