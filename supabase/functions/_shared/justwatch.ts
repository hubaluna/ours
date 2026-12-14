import type { MovieCandidate } from "./metadata.ts";
import { publicUrl } from "./urls.ts";

export const JUSTWATCH_GENRE_MAP: Record<string, string> = {
  cmy: "Комедія",
  crm: "Детектив",
  doc: "Документальний",
  drm: "Драма",
  fml: "Сімейний",
  msc: "Мюзикл",
  wsn: "Вестерн",
  act: "Бойовик",
  spt: "Спорт",
  rly: "Реаліті-шоу",
  hst: "Історичний",
  ani: "Анімація",
  fnt: "Фентезі",
  hrr: "Жахи",
  trl: "Трилер",
  rma: "Мелодрама",
  scf: "Фантастика",
  war: "Військовий",
};

const JUSTWATCH_GRAPHQL_URL = "https://apis.justwatch.com/graphql";

const JUSTWATCH_SEARCH_QUERY = `query GetSearchTitles($country: Country!, $language: Language!, $first: Int!, $searchQuery: String!) {
  popularTitles(country: $country, first: $first, filter: { searchQuery: $searchQuery }) {
    edges {
      node {
        id
        objectType
        content(country: $country, language: $language) {
          title
          originalTitle
          fullPath
          originalReleaseYear
          shortDescription
          posterUrl
          genres {
            shortName
            translation(language: $language)
          }
          externalIds {
            imdbId
            tmdbId
          }
        }
      }
    }
  }
}`;

export function formatJustWatchPoster(
  rawPath: string | null | undefined,
  profile: "s332" | "s592" = "s592",
): string {
  const clean = typeof rawPath === "string" ? rawPath.trim() : "";
  if (!clean.startsWith("/poster/")) return "";
  const formatted = clean
    .replace("{profile}", profile)
    .replace("{format}", "jpg");
  return publicUrl(`https://images.justwatch.com${formatted}`);
}

export function mapJustWatchGenres(
  genres: Array<{ shortName?: string; translation?: string }> | null | undefined,
): string[] {
  if (!Array.isArray(genres)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of genres) {
    const code =
      typeof item?.shortName === "string"
        ? item.shortName.trim().toLowerCase()
        : "";
    if (!code || code === "eur") continue;
    const mapped = JUSTWATCH_GENRE_MAP[code];
    if (!mapped) continue;
    const key = mapped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mapped);
    if (out.length >= 4) break;
  }
  return out;
}

type JustWatchEdge = {
  node?: {
    id?: string;
    objectType?: string;
    content?: {
      title?: string | null;
      originalTitle?: string | null;
      fullPath?: string | null;
      originalReleaseYear?: number | null;
      shortDescription?: string | null;
      posterUrl?: string | null;
      genres?: Array<{ shortName?: string; translation?: string }> | null;
      externalIds?: { imdbId?: string | null; tmdbId?: string | null } | null;
    } | null;
  } | null;
};

export async function searchJustWatch(
  query: string,
  options?: {
    preferSeries?: boolean;
    year?: number | null;
    imdbId?: string;
    signal?: AbortSignal;
    fetcher?: typeof fetch;
  },
): Promise<MovieCandidate[]> {
  const cleanQuery = query.trim();
  if (cleanQuery.length < 2) return [];
  if (options?.signal?.aborted) return [];

  const timeoutSignal = AbortSignal.timeout(4500);
  const combinedSignal =
    options?.signal && "any" in AbortSignal
      ? AbortSignal.any([options.signal, timeoutSignal])
      : options?.signal || timeoutSignal;
  const doFetch = options?.fetcher ?? fetch;

  try {
    const response = await doFetch(JUSTWATCH_GRAPHQL_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "ours/2.1",
      },
      body: JSON.stringify({
        operationName: "GetSearchTitles",
        variables: {
          country: "UA",
          language: "uk",
          first: 6,
          searchQuery: cleanQuery,
        },
        query: JUSTWATCH_SEARCH_QUERY,
      }),
      signal: combinedSignal,
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as {
      data?: { popularTitles?: { edges?: JustWatchEdge[] } };
    };
    const edges = payload?.data?.popularTitles?.edges;
    if (!Array.isArray(edges) || !edges.length) return [];

    const ranked: Array<{ candidate: MovieCandidate; index: number }> = [];
    edges.forEach((edge, index) => {
      const node = edge?.node;
      const c = node?.content;
      const title = typeof c?.title === "string" ? c.title.trim() : "";
      if (!node?.id || !title) return;

      const imdbId =
        typeof c?.externalIds?.imdbId === "string"
          ? c.externalIds.imdbId.trim()
          : "";
      const fullPath =
        typeof c?.fullPath === "string" && c.fullPath.startsWith("/")
          ? publicUrl(`https://www.justwatch.com${c.fullPath}`)
          : "";
      const url = imdbId
        ? `https://www.imdb.com/title/${encodeURIComponent(imdbId)}/`
        : fullPath ||
          `https://www.justwatch.com/ua/title/${encodeURIComponent(node.id)}`;
      if (!url) return;

      const rawYear = Number(c?.originalReleaseYear);
      const year =
        Number.isInteger(rawYear) && rawYear >= 1888 && rawYear <= 2035
          ? rawYear
          : null;
      const media_type: "movie" | "series" =
        node.objectType === "SHOW" ? "series" : "movie";
      const original_title =
        typeof c?.originalTitle === "string" ? c.originalTitle.trim() : "";

      ranked.push({
        index,
        candidate: {
          title,
          ...(original_title ? { original_title } : {}),
          url,
          image_url: formatJustWatchPoster(c?.posterUrl, "s592"),
          description: String(c?.shortDescription || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 1800),
          year,
          genres: mapJustWatchGenres(c?.genres),
          ...(imdbId ? { imdb_id: imdbId } : {}),
          media_type,
          source: "justwatch",
        },
      });
    });

    const targetImdb = options?.imdbId?.trim().toLowerCase() || "";
    const targetYear = options?.year ?? null;
    const preferSeries = options?.preferSeries;

    ranked.sort((a, b) => {
      const ca = a.candidate;
      const cb = b.candidate;
      if (targetImdb) {
        const aImdb = Number(ca.imdb_id?.toLowerCase() === targetImdb);
        const bImdb = Number(cb.imdb_id?.toLowerCase() === targetImdb);
        if (bImdb !== aImdb) return bImdb - aImdb;
      }
      if (targetYear) {
        const aYear = Number(
          ca.year !== null && Math.abs(ca.year - targetYear) <= 1,
        );
        const bYear = Number(
          cb.year !== null && Math.abs(cb.year - targetYear) <= 1,
        );
        if (bYear !== aYear) return bYear - aYear;
      }
      if (preferSeries !== undefined) {
        const desiredType = preferSeries ? "series" : "movie";
        const aType = Number(ca.media_type === desiredType);
        const bType = Number(cb.media_type === desiredType);
        if (bType !== aType) return bType - aType;
      }
      return a.index - b.index;
    });

    return ranked.map((item) => item.candidate);
  } catch {
    return [];
  }
}
