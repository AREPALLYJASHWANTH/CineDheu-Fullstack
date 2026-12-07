/**
 * Independent server-side transports for observed external hosts.
 *
 * These clients intentionally expose only caller-supplied relative paths. No
 * endpoint from static APK evidence is considered verified until it is tested
 * against an authorized live service with its documented request/response.
 */

export type QueryValue = string | number | boolean | null | undefined;
export type QueryParams = Record<string, QueryValue>;

export interface IndependentApiRequestOptions {
  query?: QueryParams;
  headers?: Record<string, string>;
  /** JSON request body. Do not combine with `body`. */
  json?: unknown;
  body?: BodyInit | null;
  method?: string;
  signal?: AbortSignal;
  cache?: RequestCache;
  timeoutMs?: number;
}

export interface IndependentApiClient {
  readonly name: string;
  readonly baseUrl: string;
  readonly request: (path: string, options?: IndependentApiRequestOptions) => Promise<Response>;
  readonly get: (path: string, query?: QueryParams, options?: Omit<IndependentApiRequestOptions, "query" | "method" | "json" | "body">) => Promise<Response>;
  readonly post: (
    path: string,
    jsonBody?: unknown,
    options?: Omit<IndependentApiRequestOptions, "json" | "method">
  ) => Promise<Response>;
}

export class IndependentApiError extends Error {
  constructor(
    message: string,
    readonly clientName: string,
    readonly path: string,
    readonly causeType?: string
  ) {
    super(message);
    this.name = "IndependentApiError";
  }
}

interface ClientConfig {
  name: string;
  baseUrl: string;
  headers?: Record<string, string> | (() => Record<string, string>);
  defaultQuery?: QueryParams | (() => QueryParams);
  timeoutMs?: number;
}

function normalizedBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
}

function cleanRelativePath(path: string): string {
  if (!path || typeof path !== "string") throw new Error("API path is required.");
  if (/^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith("//") || path.includes("\\")) {
    throw new Error("API path must be a relative HTTP path, not an absolute URL.");
  }
  const relative = path.replace(/^\/+/, "");
  if (relative.split("/").some((segment) => segment === "..")) {
    throw new Error("API path may not contain parent-directory segments.");
  }
  return relative;
}

export function buildIndependentApiUrl(baseUrl: string, path: string, query: QueryParams = {}): URL {
  const root = normalizedBaseUrl(baseUrl);
  const relative = cleanRelativePath(path);
  const url = new URL(relative, root);
  const rootUrl = new URL(root);
  const rootPath = rootUrl.pathname.endsWith("/") ? rootUrl.pathname : `${rootUrl.pathname}/`;
  if (url.origin !== rootUrl.origin || !url.pathname.startsWith(rootPath)) {
    throw new Error("API path escapes the configured client base URL.");
  }
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    url.searchParams.set(key, String(value));
  }
  return url;
}

function resolveHeaders(headers?: Record<string, string> | (() => Record<string, string>)): Record<string, string> {
  return typeof headers === "function" ? headers() : headers || {};
}

function resolveQuery(query?: QueryParams | (() => QueryParams)): QueryParams {
  return typeof query === "function" ? query() : query || {};
}

export function createIndependentApiClient(config: ClientConfig): IndependentApiClient {
  const baseUrl = normalizedBaseUrl(config.baseUrl);
  const timeoutMs = config.timeoutMs ?? 15000;

  const request = async (path: string, options: IndependentApiRequestOptions = {}): Promise<Response> => {
    const query = { ...resolveQuery(config.defaultQuery), ...(options.query || {}) };
    const url = buildIndependentApiUrl(baseUrl, path, query);
    const headers = new Headers(resolveHeaders(config.headers));
    for (const [key, value] of Object.entries(options.headers || {})) headers.set(key, value);

    let body = options.body;
    if (options.json !== undefined) {
      if (options.body !== undefined && options.body !== null) throw new Error("Choose either `json` or `body`, not both.");
      body = JSON.stringify(options.json);
      if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json;charset=UTF-8");
    }

    const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? timeoutMs);
    const signal = options.signal || timeoutSignal;
    try {
      return await fetch(url, {
        method: options.method || "GET",
        headers,
        body,
        signal,
        cache: options.cache
      });
    } catch (err) {
      // Never include URLs (which may contain API keys), headers, bodies, or provider secrets in errors.
      throw new IndependentApiError(
        `${config.name} request failed.`,
        config.name,
        path.replace(/[?#].*$/, ""),
        err instanceof Error ? err.name : typeof err
      );
    }
  };

  return {
    name: config.name,
    baseUrl,
    request,
    get: (path, query, options) => request(path, { ...options, query, method: "GET" }),
    post: (path, jsonBody, options) => request(path, { ...options, json: jsonBody, method: "POST" })
  };
}

/** MovieBox / WeFeed observed host; observed routes still require live authorization and schema verification. */
export const aoneRoomClient = createIndependentApiClient({
  name: "api6.aoneroom.com",
  baseUrl: "https://api6.aoneroom.com/",
  headers: {
    "User-Agent": "MovieBoxPro/16.2.1 (Android 12; Pixel 6)",
    "X-M-Version": "16.2.1",
    Accept: "application/json",
    "Content-Type": "application/json;charset=UTF-8",
    Referer: "https://api6.aoneroom.com/",
    "X-Play-Mode": "2"
  }
});

/** Separate observed Castle/alternate API host; provider mapping is not asserted. */
export const inMovieBoxClient = createIndependentApiClient({
  name: "api.inmoviebox.com",
  baseUrl: "https://api.inmoviebox.com/",
  headers: { Accept: "application/json", "Content-Type": "application/json;charset=UTF-8" }
});

/** Separate AniFam API host; no route contracts are inferred. */
export const aniFamClient = createIndependentApiClient({
  name: "anifam.net",
  baseUrl: "https://anifam.net/",
  headers: { Accept: "application/json", "Content-Type": "application/json;charset=UTF-8" }
});

/** Independent TMDb v3 client. Credentials stay server-side; no route is called by this module. */
export const tmdbClient = createIndependentApiClient({
  name: "api.themoviedb.org",
  baseUrl: "https://api.themoviedb.org/3/",
  headers: { Accept: "application/json", "Content-Type": "application/json;charset=UTF-8" },
  defaultQuery: () => ({ api_key: process.env.TMDB_API_KEY?.trim() || null })
});

/** Independent OpenSubtitles client; authentication uses a server-only API key header when configured. */
export const openSubtitlesClient = createIndependentApiClient({
  name: "api.opensubtitles.com",
  baseUrl: "https://api.opensubtitles.com/api/v1/",
  headers: () => ({
    Accept: "application/json",
    "Content-Type": "application/json;charset=UTF-8",
    "User-Agent": "NovaFilm/2.0",
    ...(process.env.OPENSUBTITLES_API_KEY?.trim() ? { "Api-Key": process.env.OPENSUBTITLES_API_KEY!.trim() } : {})
  })
});
