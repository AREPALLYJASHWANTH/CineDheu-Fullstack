import { afterEach, describe, expect, it } from "vitest";
import {
  aoneRoomClient,
  aniFamClient,
  buildIndependentApiUrl,
  createIndependentApiClient,
  getIndependentClientRegistry,
  inMovieBoxClient,
  openSubtitlesClient,
  tmdbClient
} from "@/lib/api/independent-clients";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.TMDB_API_KEY;
  delete process.env.OPENSUBTITLES_API_KEY;
});

describe("independent external API clients", () => {
  it("creates separate clients for every required observed host and base URL", () => {
    expect(aoneRoomClient.baseUrl).toBe("https://api6.aoneroom.com/");
    expect(inMovieBoxClient.baseUrl).toBe("https://api.inmoviebox.com/");
    expect(aniFamClient.baseUrl).toBe("https://anifam.net/");
    expect(tmdbClient.baseUrl).toBe("https://api.themoviedb.org/3/");
    expect(openSubtitlesClient.baseUrl).toBe("https://api.opensubtitles.com/api/v1/");

    const clients = [aoneRoomClient, inMovieBoxClient, aniFamClient, tmdbClient, openSubtitlesClient];
    expect(new Set(clients).size).toBe(5);
    expect(new Set(clients.map((client) => client.baseUrl)).size).toBe(5);
  });

  it("joins caller-supplied relative routes without changing a client's origin or base path", () => {
    expect(buildIndependentApiUrl("https://api.themoviedb.org/3/", "search/movie", { query: "Dunki", page: 1 }).toString()).toBe(
      "https://api.themoviedb.org/3/search/movie?query=Dunki&page=1"
    );
    expect(buildIndependentApiUrl("https://api6.aoneroom.com/", "/wefeed-mobile-bff/subject-api/get").toString()).toBe(
      "https://api6.aoneroom.com/wefeed-mobile-bff/subject-api/get"
    );
    expect(() => buildIndependentApiUrl("https://api6.aoneroom.com/", "https://evil.example/path")).toThrow();
    expect(() => buildIndependentApiUrl("https://api6.aoneroom.com/", "//evil.example/path")).toThrow();
    expect(() => buildIndependentApiUrl("https://api6.aoneroom.com/", "../secret")).toThrow();
    expect(() => buildIndependentApiUrl("https://api6.aoneroom.com/", "foo/../../secret")).toThrow();
  });

  it("applies independent headers and server-only credentials only to the intended client", async () => {
    process.env.TMDB_API_KEY = "tmdb-server-secret";
    process.env.OPENSUBTITLES_API_KEY = "subtitles-server-secret";
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response("{}", { status: 200 });
    };

    await aoneRoomClient.get("observed-route");
    await tmdbClient.get("search/movie", { query: "Dunki" });
    await openSubtitlesClient.get("subtitles", { languages: "en" });

    const movieBoxHeaders = new Headers(calls[0]?.init?.headers);
    expect(movieBoxHeaders.get("X-M-Version")).toBe("16.2.1");
    expect(movieBoxHeaders.get("X-Play-Mode")).toBe("2");
    expect(movieBoxHeaders.get("Referer")).toBe("https://api6.aoneroom.com/");
    expect(movieBoxHeaders.get("User-Agent")).toContain("MovieBoxPro/16.2.1");
    expect(movieBoxHeaders.has("Api-Key")).toBe(false);

    const tmdbUrl = new URL(calls[1]?.url || "");
    expect(tmdbUrl.origin).toBe("https://api.themoviedb.org");
    expect(tmdbUrl.pathname).toBe("/3/search/movie");
    expect(tmdbUrl.searchParams.get("query")).toBe("Dunki");
    expect(tmdbUrl.searchParams.get("api_key")).toBe("tmdb-server-secret");
    expect(new Headers(calls[1]?.init?.headers).has("Api-Key")).toBe(false);

    const subtitlesUrl = new URL(calls[2]?.url || "");
    expect(subtitlesUrl.origin).toBe("https://api.opensubtitles.com");
    expect(subtitlesUrl.pathname).toBe("/api/v1/subtitles");
    expect(new Headers(calls[2]?.init?.headers).get("Api-Key")).toBe("subtitles-server-secret");
    expect(calls[1]?.url).not.toContain(calls[0]?.url || "never");
  });

  it("serializes JSON, supports caller query fields, and sanitizes transport errors", async () => {
    globalThis.fetch = async () => new Response("{}", { status: 200 });
    let seenBody: BodyInit | null | undefined;
    let seenUrl = "";
    globalThis.fetch = async (input, init) => {
      seenUrl = String(input);
      seenBody = init?.body;
      return new Response("{}", { status: 200 });
    };

    const client = createIndependentApiClient({ name: "test", baseUrl: "https://example.test/api/" });
    await client.post("items", { title: "Example" }, { query: { dryRun: true } });
    expect(seenUrl).toBe("https://example.test/api/items?dryRun=true");
    expect(seenBody).toBe('{"title":"Example"}');

    globalThis.fetch = async () => {
      throw new Error("https://example.test/items?api_key=SECRET");
    };
    let thrown: unknown;
    try {
      await client.get("items", { api_key: "SECRET" });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(String(thrown)).not.toContain("SECRET");
    expect(String(thrown)).not.toContain("https://example.test/items");
  });

  it("reports safe independent client registry metadata without exposing API keys", () => {
    process.env.TMDB_API_KEY = "tmdb-secret-value";
    process.env.OPENSUBTITLES_API_KEY = "subs-secret-value";

    const registry = getIndependentClientRegistry();
    expect(registry).toHaveLength(5);
    expect(registry.map((c) => c.baseUrl)).toEqual([
      "https://api6.aoneroom.com/",
      "https://api.inmoviebox.com/",
      "https://anifam.net/",
      "https://api.themoviedb.org/3/",
      "https://api.opensubtitles.com/api/v1/"
    ]);
    expect(registry.find((c) => c.id === "tmdb")?.configured).toBe(true);
    expect(registry.find((c) => c.id === "opensubtitles")?.configured).toBe(true);
    const serialized = JSON.stringify(registry);
    expect(serialized).not.toContain("tmdb-secret-value");
    expect(serialized).not.toContain("subs-secret-value");
  });
});
