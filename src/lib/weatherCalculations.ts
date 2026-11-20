import type { WeatherForecastPoint } from '../types/pahaadsafe';

export interface IstClockContext {
  dateStr: string;
  hour: number;
  hourKey: string;
  hourLabel: string;
}

export interface RainfallWindowSummary {
  status: 'complete' | 'partial' | 'unavailable';
  totalMm: number | null;
  observedHours: number;
  expectedHours: number;
  startHourKey: string;
  endHourKey: string;
}

export interface CurrentHourWeatherResult {
  status: 'available' | 'missing';
  point: WeatherForecastPoint | null;
  expectedHourKey: string;
  hourLabel: string;
}

/**
 * Computes current date and hour in Asia/Kolkata (IST, UTC+05:30, no DST)
 * independent of the host browser or server timezone.
 */
export function getIstClockContext(now: Date = new Date()): IstClockContext {
  const dateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const rawHour = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const hour = Number(rawHour) % 24;
  const hourStr = String(hour).padStart(2, '0');
  return {
    dateStr,
    hour,
    hourKey: `${dateStr}T${hourStr}:00`,
    hourLabel: `${hourStr}:00 IST`,
  };
}

/**
 * Adds an integer number of hours to an IST hour key ('YYYY-MM-DDTHH:00').
 * Uses UTC calendar arithmetic purely on the fixed-offset IST clock fields.
 */
export function addHoursToIstHourKey(hourKey: string, offsetHours: number): string {
  const [datePart, timePart = '00:00'] = hourKey.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour] = timePart.split(':').map(Number);
  const utcMs = Date.UTC(year, month - 1, day, hour + offsetHours, 0, 0);
  const d = new Date(utcMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:00`;
}

/**
 * Selects the hourly observation matching the exact current IST hour.
 * Never silently substitutes midnight (00:00) or an arbitrary hour when missing.
 */
export function selectCurrentIstHourObservation(
  hourly: WeatherForecastPoint[],
  clock: IstClockContext
): CurrentHourWeatherResult {
  const match = hourly.find((h) => h.time === clock.hourKey) ?? null;
  if (
    !match ||
    !Number.isFinite(match.temperature_c) ||
    !Number.isFinite(match.relative_humidity_pct) ||
    !Number.isFinite(match.wind_speed_kmh)
  ) {
    return {
      status: 'missing',
      point: null,
      expectedHourKey: clock.hourKey,
      hourLabel: clock.hourLabel,
    };
  }
  return {
    status: 'available',
    point: match,
    expectedHourKey: clock.hourKey,
    hourLabel: clock.hourLabel,
  };
}

/**
 * Sums forward-looking hourly precipitation starting at `startHourKey`
 * over `expectedHours` contiguous hourly slots.
 * Distinguishes complete coverage, partial coverage, and unavailable coverage
 * instead of silently treating missing hourly slots as 0 mm.
 */
export function computeForwardRainfallWindow(
  hourly: WeatherForecastPoint[],
  startHourKey: string,
  expectedHours: number
): RainfallWindowSummary {
  const byTime = new Map<string, WeatherForecastPoint>();
  for (const point of hourly) {
    if (point?.time) {
      byTime.set(point.time, point);
    }
  }

  let observedHours = 0;
  let total = 0;

  for (let i = 0; i < expectedHours; i++) {
    const slotKey = addHoursToIstHourKey(startHourKey, i);
    const pt = byTime.get(slotKey);
    if (pt && Number.isFinite(pt.precipitation_mm)) {
      observedHours++;
      total += pt.precipitation_mm;
    }
  }

  const endHourKey = addHoursToIstHourKey(startHourKey, Math.max(0, expectedHours - 1));

  if (observedHours === 0) {
    return {
      status: 'unavailable',
      totalMm: null,
      observedHours: 0,
      expectedHours,
      startHourKey,
      endHourKey,
    };
  }

  if (observedHours < expectedHours) {
    return {
      status: 'partial',
      totalMm: Number(total.toFixed(1)),
      observedHours,
      expectedHours,
      startHourKey,
      endHourKey,
    };
  }

  return {
    status: 'complete',
    totalMm: Number(total.toFixed(1)),
    observedHours,
    expectedHours,
    startHourKey,
    endHourKey,
  };
}

/**
 * Returns chronological hourly records starting from `startHourKey` up to `maxHours`.
 */
export function getForwardHourlySeries(
  hourly: WeatherForecastPoint[],
  startHourKey: string,
  maxHours = 72
): WeatherForecastPoint[] {
  const endHourKey = addHoursToIstHourKey(startHourKey, Math.max(0, maxHours - 1));
  return hourly
    .filter((h) => h.time >= startHourKey && h.time <= endHourKey)
    .sort((a, b) => a.time.localeCompare(b.time))
    .slice(0, maxHours);
}
