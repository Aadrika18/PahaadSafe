// Shared by the server (src/server/weatherService.ts) and the browser fallback
// (src/lib/api.ts) so both ask Open-Meteo for exactly the same forecast.

export const CORRIDOR_FORECAST_POINTS = [
  { node_id: 'CORR_LOWER_SHIVMANDIR', latitude: 30.4124, longitude: 78.0805 },
  { node_id: 'CORR_MID_GALOGI', latitude: 30.4225, longitude: 78.0724 },
  { node_id: 'CORR_UPPER_JPBEND', latitude: 30.4491, longitude: 78.0821 },
] as const;

export const OPEN_METEO_HOURLY =
  'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m';
export const OPEN_METEO_DAILY =
  'weather_code,precipitation_sum,precipitation_hours,temperature_2m_max,temperature_2m_min,wind_speed_10m_max';

// One request for all corridor points: Open-Meteo accepts comma-separated
// coordinates and returns a JSON list in the same order.
export function buildCorridorForecastUrl(): string {
  const params = new URLSearchParams({
    latitude: CORRIDOR_FORECAST_POINTS.map((p) => p.latitude).join(','),
    longitude: CORRIDOR_FORECAST_POINTS.map((p) => p.longitude).join(','),
    hourly: OPEN_METEO_HOURLY,
    daily: OPEN_METEO_DAILY,
    timezone: 'Asia/Kolkata',
    forecast_days: '14',
    past_days: '3',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}
