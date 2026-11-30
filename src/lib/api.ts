export function resolveApiBase(
  env: Record<string, string | undefined> | undefined = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  ).env
): string {
  const raw = env?.VITE_API_URL || env?.VITE_API_BASE_URL || '';
  return raw.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
}

export function buildApiUrl(path: string, apiBase = resolveApiBase()): string {
  const cleanBase = apiBase.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
  let normalizedPath = path.trim();
  if (!normalizedPath.startsWith('/')) {
    normalizedPath = `/${normalizedPath}`;
  }
  if (normalizedPath !== '/api' && !normalizedPath.startsWith('/api/')) {
    normalizedPath = `/api${normalizedPath}`;
  }
  return `${cleanBase}${normalizedPath}`;
}

export async function parseApiResponse<T>(
  res: Response,
  url: string,
  apiBase: string
): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trimStart();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html');

  if (!res.ok) {
    if (looksLikeHtml) {
      throw new Error(
        `API request to ${url} failed with HTTP ${res.status} (received HTML instead of JSON${
          !apiBase ? '; verify VITE_API_URL is configured' : ''
        }).`
      );
    }
    if (rawText) {
      try {
        const errJson = JSON.parse(rawText) as {
          error?: string;
          detail?: string;
          message?: string;
        };
        const msg = errJson.error || errJson.detail || errJson.message;
        if (msg) {
          throw new Error(msg);
        }
      } catch (e) {
        if (e instanceof Error && e.name !== 'SyntaxError') {
          throw e;
        }
      }
      throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 200)}`);
    }
    throw new Error(`API error ${res.status} from ${url}`);
  }

  if (looksLikeHtml) {
    throw new Error(
      `API endpoint ${url} returned HTML instead of JSON. ${
        !apiBase
          ? 'VITE_API_URL is not configured in this build, so requests are hitting the frontend static host instead of the backend API.'
          : 'Verify that VITE_API_URL points directly to the PahaadSafe API server and that the requested route exists.'
      }`
    );
  }

  if (!rawText) {
    throw new Error(`API endpoint ${url} returned an empty response body.`);
  }

  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new Error(
      `API endpoint ${url} returned invalid JSON (content-type: ${contentType || 'unknown'}).`
    );
  }
}

// Render's free tier sleeps after ~15 min idle and can take 30-60 s to wake.
// Every PahaadSafe endpoint is read-only (POST /plan and /simulate only compute),
// so retrying a timed-out or gateway-failed request is safe.
const REQUEST_TIMEOUT_MS = 60000;
const MAX_ATTEMPTS = 3;
const RETRYABLE_STATUS = new Set([502, 503, 504]);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const apiBase = resolveApiBase();
  const url = buildApiUrl(path, apiBase);

  for (let attempt = 1; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const isLast = attempt >= MAX_ATTEMPTS;

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (RETRYABLE_STATUS.has(res.status) && !isLast) {
        await wait(2000 * attempt);
        continue;
      }
      return await parseApiResponse<T>(res, url, apiBase);
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      const isNetwork = err instanceof TypeError;
      if ((isTimeout || isNetwork) && !isLast) {
        await wait(2000 * attempt);
        continue;
      }
      if (isTimeout) {
        throw new Error(
          `Request to ${url} timed out after ${MAX_ATTEMPTS} attempts. The Render backend may still be waking from sleep; please reload in a minute.`
        );
      }
      if (isNetwork) {
        throw new Error(
          `Unable to reach API at ${url} (${(err as Error).message}). Verify the backend is running and CORS allows this origin.`
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
}

export async function apiGet<T>(path: string): Promise<T> {
  return requestJson<T>(path);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  return requestJson<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
