import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { apiGet } from '../lib/api';
import { formatMm, formatScore } from '../lib/riskStyles';
import { RiskLabel } from '../components/RiskLabel';
import { CorridorMap } from '../components/CorridorMap';
import type {
  AlternativeRoute,
  RoadSegment,
  RouteRiskAssessment,
  VehicleType,
} from '../types/pahaadsafe';

interface RoutesPayload {
  date: string;
  vehicle_type: VehicleType;
  weather_status: string;
  forecast_horizon_end: string | null;
  routes: AlternativeRoute[];
  assessments: RouteRiskAssessment[];
}

export function RouteComparisonSection() {
  const [date, setDate] = useState(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  );
  const [vehicleType, setVehicleType] = useState<VehicleType>('light_car');
  const [data, setData] = useState<RoutesPayload | null>(null);
  const [segments, setSegments] = useState<RoadSegment[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('RT-MAIN-SH01');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRoutes = async () => {
    setLoading(true);
    setError(null);
    try {
      const [rtRes, segRes] = await Promise.all([
        apiGet<RoutesPayload>(
          `/api/routes?date=${encodeURIComponent(date)}&vehicleType=${encodeURIComponent(vehicleType)}`
        ),
        segments.length === 0
          ? apiGet<{ segments: RoadSegment[] }>('/api/segments?live=false')
          : Promise.resolve({ segments }),
      ]);
      setData(rtRes);
      if (segments.length === 0) setSegments(segRes.segments);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load route comparison');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRoutes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, vehicleType]);

  const scatterData =
    data?.assessments
      .filter((a) => a.overall_score !== null)
      .map((a) => ({
        route_id: a.route_id,
        name: a.route_name,
        distance_km: a.distance_km,
        risk_score: a.overall_score,
        duration_min: a.est_freeflow_min ?? 45,
        risk_level: a.risk_level,
      })) || [];

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#172B21]">
            Alternative Route Trade-off Comparison
          </h2>
          <p className="text-xs text-[#5C6760] mt-0.5">
            Shorter routes are not necessarily safer, and alternate routes are never automatically classified safe. Routes with hard closures or unmetalled/barred restrictions are flagged unavailable.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div>
            <label className="block text-[11px] text-[#5C6760] mb-0.5">Travel Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-md border border-[#D2D7D3] px-2.5 py-1.5 text-xs font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[#5C6760] mb-0.5">Vehicle Type</label>
            <select
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value as VehicleType)}
              className="rounded-md border border-[#D2D7D3] px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="light_car">Light Car</option>
              <option value="suv">SUV</option>
              <option value="two_wheeler">Two-Wheeler</option>
              <option value="heavy_vehicle">Heavy Vehicle / Bus</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-xs text-[#7D2020]">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="h-72 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />
      ) : (
        <>
          {/* Scatter Plot + Map */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21]">
                Distance vs. Estimated Risk Score (Bubble = OSRM Free-Flow Duration)
              </h3>
              <p className="text-xs text-[#5C6760] mt-0.5 mb-3">
                Duration reflects OSRM free-flow routing estimates from alternative_routes_geometry.geojson; real monsoon hill transit is longer.
              </p>
              <div className="h-72">
                {scatterData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-[#5C6760]">
                    Forecast unavailable for {date}; risk scores cannot be plotted.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 12, right: 20, bottom: 16, left: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                      <XAxis
                        type="number"
                        dataKey="distance_km"
                        name="Distance"
                        unit=" km"
                        tick={{ fontSize: 11, fill: '#5C6760' }}
                      />
                      <YAxis
                        type="number"
                        dataKey="risk_score"
                        name="Risk Score"
                        domain={[0, 100]}
                        tick={{ fontSize: 11, fill: '#5C6760' }}
                      />
                      <ZAxis type="number" dataKey="duration_min" range={[120, 680]} name="OSRM Free-Flow (min)" />
                      <Tooltip
                        cursor={{ strokeDasharray: '3 3' }}
                        content={({ payload }) => {
                          if (!payload || payload.length === 0) return null;
                          const item = payload[0].payload as (typeof scatterData)[number];
                          return (
                            <div className="rounded border border-[#D2D7D3] bg-white p-2.5 text-xs shadow-sm">
                              <div className="font-semibold text-[#172B21]">{item.route_id}</div>
                              <div className="text-[#5C6760]">
                                Distance: <span className="font-mono-tabular">{item.distance_km} km</span> · OSRM: <span className="font-mono-tabular">{item.duration_min} min</span>
                              </div>
                              <div className="text-[#5C6760]">
                                Risk: <span className="font-mono-tabular">{item.risk_score}/100</span> ({item.risk_level})
                              </div>
                            </div>
                          );
                        }}
                      />
                      <Scatter data={scatterData} fill="#496B59" />
                    </ScatterChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#172B21]">
                  OSRM-Verified Route Geometries
                </h3>
                <span className="text-xs font-mono-tabular text-[#5C6760]">
                  Selected: {selectedRouteId}
                </span>
              </div>
              <CorridorMap
                segments={segments}
                routes={data.routes}
                layers={{
                  mainCorridor: true,
                  altRoutes: true,
                  landslides: false,
                  closures: false,
                  segmentBoundaries: false,
                  rainfallNodes: false,
                }}
                selectedRouteId={selectedRouteId}
                heightClass="h-72"
              />
            </div>
          </div>

          {/* Comparative Matrix */}
          <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#172B21] mb-3">
              Detailed Route Trade-off Matrix
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E6E1] text-[#5C6760]">
                    <th className="py-2 pr-3 font-medium">Route</th>
                    <th className="py-2 px-3 font-medium text-right">Distance</th>
                    <th className="py-2 px-3 font-medium text-right">Est. Free-Flow</th>
                    <th className="py-2 px-3 font-medium text-right">Slides / Closures</th>
                    <th className="py-2 px-3 font-medium text-right">24h Rain</th>
                    <th className="py-2 px-3 font-medium text-right">Dist-Wtd / Max</th>
                    <th className="py-2 px-3 font-medium">Passability Status</th>
                    <th className="py-2 pl-3 font-medium text-right">Assessment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1ED]">
                  {data.assessments.map((rt) => (
                    <tr
                      key={rt.route_id}
                      onClick={() => setSelectedRouteId(rt.route_id)}
                      className={`cursor-pointer transition-colors ${
                        selectedRouteId === rt.route_id ? 'bg-[#F2F5F2]' : 'hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <td className="py-3 pr-3 max-w-xs">
                        <div className="font-mono-tabular font-semibold text-[#172B21]">
                          {rt.route_id}
                        </div>
                        <div className="text-[11px] text-[#5C6760] line-clamp-2">
                          {rt.route_name}
                        </div>
                        {rt.restriction_reasons.length > 0 && (
                          <div className="text-[11px] text-[#94371B] mt-0.5">
                            {rt.restriction_reasons[0]}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular">
                        {rt.distance_km} km
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular">
                        {rt.est_freeflow_min !== null ? `${rt.est_freeflow_min} min` : 'Unavailable'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular">
                        {rt.historical_landslide_exposure} / {rt.historical_closure_exposure}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular">
                        {formatMm(rt.forecast_rain_24h_mm)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular">
                        {formatScore(rt.distance_weighted_score)} / {formatScore(rt.max_segment_score)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`text-xs font-medium ${
                            rt.is_available ? 'text-[#2F4D3D]' : 'text-[#94371B]'
                          }`}
                        >
                          {rt.is_available ? 'Available (with caution)' : 'Unavailable / Restricted'}
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <RiskLabel level={rt.risk_level} score={rt.overall_score} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
