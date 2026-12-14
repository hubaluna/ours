import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import {
  extractPageText,
  isBadImageUrl,
  parseMetadata,
  parseArticleRecipe,
  tiktokRecipeCaption,
  type ImportKind,
  type LinkMetadata,
  publicUrl,
} from "../_shared/metadata.ts";
import { searchJustWatch } from "../_shared/justwatch.ts";
import {
  enrichMovie,
  imdbIdFromUrl,
  isGenericTikTokTitle,
  isSeriesCandidate,
  isSeriesUrl,
  type MovieSearchOptions,
  movieTitleFromUrl,
  movieYearFromUrl,
  resolveTikTokUrl,
  tiktokMetadata,
} from "../_shared/movie-search.ts";
import { fetchPublicPage } from "../_shared/fetch-page.ts";
import { createPreviewHandler } from "../_shared/preview-handler.ts";
import {
  hasGeminiKey,
  isJunkMovieTitle,
  isThinMovieDescription,
  looksUkrainianText,
  parseRecipeTextWithGemini,
  polishMovieWithGemini,
  refineMovieWithGemini,
  refineWishWithGemini,
} from "../_shared/gemini.ts";

const NBU_FALLBACK_RATES: Record<string, number> = {
  USD: 41.5,
  EUR: 45.0,
  PLN: 10.5,
  GBP: 52.5,
};
const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  PLN: "zł",
  GBP: "£",
};
const nbuRateCache = new Map<string, { rate: number; fetchedAt: number }>();
const NBU_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

async function fetchNbuRate(
  currency: string,
  signal?: AbortSignal,
): Promise<number | null> {
  const code = currency.toUpperCase();
  if (code === "UAH") return 1;
  const cached = nbuRateCache.get(code);
  if (cached && Date.now() - cached.fetchedAt < NBU_CACHE_TTL_MS) {
    return cached.rate;
  }
  try {
    const timeoutSignal = AbortSignal.timeout(3500);
    const combined =
      signal && "any" in AbortSignal
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;
    const res = await fetch(
      `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=${encodeURIComponent(code)}&json`,
      { signal: combined },
    );
    if (res.ok) {
      const data = (await res.json()) as Array<{ rate?: number }>;
      const rate = Number(data?.[0]?.rate);
      if (Number.isFinite(rate) && rate > 0) {
        nbuRateCache.set(code, { rate, fetchedAt: Date.now() });
        return rate;
      }
    }
  } catch {
    /* Fall back to approximate rate. */
  }
  return NBU_FALLBACK_RATES[code] ?? null;
}

const cleanPreviewImage = (raw: string): string => {
  const safe = publicUrl(raw || "");
  return safe && !isBadImageUrl(safe) ? safe : "";
};

const hasMessyMovieTitle = (title: string): boolean =>
  /(?:дивитися|дивитись|смотреть)\s+онлайн|онлайн\s+українською|\b(?:\d+\s*сезон|season\s*\d+|дорама|всі\s+серії)\b|[|•]/i.test(
    title,
  );

const isSocialAuthorTitle = (title: string): boolean =>
  isGenericTikTokTitle(title) ||
  /\(@[^)]+\)\s*(?:у додатку Threads|on Threads|•\s*Instagram|на Instagram)/i.test(
    title.trim(),
  );

const origins = (
  Deno.env.get("ALLOWED_ORIGINS") || "https://hubaluna.github.io"
)
  .split(",")
  .map((s) => s.trim());
Deno.serve(
  createPreviewHandler({
    origins,
    authorize: async (authorization) => {
      const client = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        {
          global: { headers: { Authorization: authorization } },
          auth: { persistSession: false },
        },
      );
      const {
        data: { user },
        error,
      } = await client.auth.getUser();
      if (error || !user) return 401;
      const membership = await client.rpc("current_couple");
      if (membership.error || !membership.data) return 403;
      const budget = await client.rpc("consume_link_import");
      if (budget.error || !budget.data) return 429;
      return 200;
    },
    load: async (
      url: string,
      kind: ImportKind,
      signal: AbortSignal,
      query?: string,
    ) => {
      const resolve = async (host: string) => {
        const results = await Promise.allSettled([
          Deno.resolveDns(host, "A", { signal }),
          Deno.resolveDns(host, "AAAA", { signal }),
        ]);
        if (signal.aborted) throw new Error("TIMEOUT");
        return results.flatMap((r) =>
          r.status === "fulfilled" ? r.value : [],
        );
      };
      const read = (target: string) => fetchPublicPage(target, resolve, signal);
      const movieOpts = (
        extra?: Partial<MovieSearchOptions>,
      ): MovieSearchOptions => ({
        justWatch: searchJustWatch,
        signal,
        ...extra,
      });

      const polishMovieFinal = async (
        current: LinkMetadata,
        rawUrl: string,
        rawSeed?: { title?: string; description?: string },
      ): Promise<LinkMetadata> => {
        const sanitized: LinkMetadata = {
          ...current,
          image_url: cleanPreviewImage(current.image_url),
        };
        if (!hasGeminiKey() || !sanitized.title.trim()) return sanitized;
        const needsTitleUk =
          !looksUkrainianText(sanitized.title) ||
          hasMessyMovieTitle(sanitized.title);
        const needsDescUk = isThinMovieDescription(sanitized.description);
        const needsGenresUk =
          sanitized.genres.length === 0 ||
          sanitized.genres.some((g) => !looksUkrainianText(g));
        const needsYear = !sanitized.year;
        if (!needsTitleUk && !needsDescUk && !needsGenresUk && !needsYear) {
          return sanitized;
        }
        const polished = await polishMovieWithGemini({
          title: sanitized.title,
          originalTitle: sanitized.alternate_title,
          description: sanitized.description,
          year: sanitized.year,
          genres: sanitized.genres,
          url: rawUrl,
          rawTitle: rawSeed?.title,
          rawDescription: rawSeed?.description,
          signal,
        });
        if (!polished) return sanitized;
        return {
          ...sanitized,
          title: polished.title || sanitized.title,
          movie_query: sanitized.movie_query || polished.title || sanitized.title,
          year: sanitized.year ?? polished.year,
          description:
            needsDescUk && polished.synopsis_uk
              ? polished.synopsis_uk
              : sanitized.description || polished.synopsis_uk,
          genres:
            needsGenresUk && polished.genres.length
              ? polished.genres
              : sanitized.genres.length
                ? sanitized.genres
                : polished.genres,
        };
      };

      const enhanceMovieWithAi = async (
        current: LinkMetadata,
        rawUrl: string,
        pageText?: string,
        extraOpts?: Partial<MovieSearchOptions>,
      ): Promise<LinkMetadata> => {
        if (!hasGeminiKey()) {
          return {
            ...current,
            image_url: cleanPreviewImage(current.image_url),
          };
        }
        const socialAuthor = isSocialAuthorTitle(current.title);
        const needsLookup =
          socialAuthor ||
          !current.metadata_url ||
          !cleanPreviewImage(current.image_url) ||
          hasMessyMovieTitle(current.title);
        if (!needsLookup) {
          return polishMovieFinal(current, rawUrl);
        }
        const ai = await refineMovieWithGemini({
          url: rawUrl,
          title: current.title,
          description: current.description,
          pageText,
          provider: current.provider,
          signal,
        });
        if (!ai?.title) {
          return socialAuthor
            ? {
                ...current,
                title: "",
                description: "",
                image_url: cleanPreviewImage(current.image_url),
              }
            : polishMovieFinal(current, rawUrl);
        }
        const alt =
          ai.original_title &&
          ai.original_title.toLowerCase() !== ai.title.toLowerCase()
            ? ai.original_title
            : current.alternate_title;
        const preferSeries =
          ai.is_series ??
          extraOpts?.preferSeries ??
          (isSeriesUrl(rawUrl) ? true : undefined);
        const seedDesc = socialAuthor
          ? ai.synopsis_uk || ""
          : current.description || ai.synopsis_uk;
        const enriched = await enrichMovie(
          {
            ...current,
            title: ai.title,
            alternate_title: alt,
            year: current.year ?? ai.year,
            description: seedDesc,
            genres: current.genres.length ? current.genres : ai.genres,
          },
          read,
          ai.title,
          movieOpts({ ...extraOpts, preferSeries }),
        );
        const merged: LinkMetadata = {
          ...enriched,
          title:
            enriched.metadata_url && looksUkrainianText(enriched.title)
              ? enriched.title
              : ai.title,
          alternate_title:
            alt || enriched.alternate_title || current.alternate_title,
          movie_query: enriched.movie_query || ai.title,
          year: enriched.year ?? ai.year,
          image_url:
            cleanPreviewImage(enriched.image_url) ||
            (socialAuthor ? "" : cleanPreviewImage(current.image_url)),
          description:
            (!isThinMovieDescription(enriched.description)
              ? enriched.description
              : "") ||
            ai.synopsis_uk ||
            (socialAuthor ? "" : enriched.description || current.description),
          genres:
            enriched.genres.length &&
            enriched.genres.every((g) => looksUkrainianText(g))
              ? enriched.genres
              : ai.genres.length
                ? ai.genres
                : enriched.genres,
        };
        return polishMovieFinal(merged, rawUrl, {
          title: socialAuthor ? ai.title : current.title,
          description: socialAuthor ? ai.synopsis_uk : current.description,
        });
      };

      const enhanceWishWithAi = async (
        current: LinkMetadata,
        rawUrl: string,
        pageText?: string,
      ): Promise<LinkMetadata> => {
        let next: LinkMetadata = {
          ...current,
          image_url: cleanPreviewImage(current.image_url),
        };
        if (hasGeminiKey()) {
          const ai = await refineWishWithGemini({
            url: rawUrl,
            title: next.title,
            description: next.description,
            pageText,
            rawPrice: next.price,
            rawCurrency: next.currency,
            signal,
          });
          if (ai) {
            next = {
              ...next,
              title: ai.title || next.title,
              description: ai.description || next.description,
              price: ai.price ?? next.price,
              currency: ai.currency || next.currency,
            };
          }
        }
        if (next.price !== null) {
          const cur = (next.currency || "").toUpperCase();
          if (cur && cur !== "UAH") {
            const rate = await fetchNbuRate(cur, signal);
            if (rate) {
              const converted = Math.round(next.price * rate);
              const sym = CURRENCY_SYMBOLS[cur] ?? cur;
              const note =
                sym === "$" || sym === "€" || sym === "£"
                  ? `${sym}${next.price}`
                  : `${next.price} ${sym}`;
              const desc = next.description.includes(note)
                ? next.description
                : [next.description, `Орієнтовна ціна: ${note}`]
                    .filter(Boolean)
                    .join(" · ");
              next = {
                ...next,
                price: converted,
                currency: "UAH",
                description: desc.slice(0, 500),
              };
            }
          } else if (!cur) {
            let isUaHost = false;
            try {
              isUaHost = new URL(rawUrl).hostname.toLowerCase().endsWith(".ua");
            } catch {
              /* ignore invalid URL */
            }
            if (isUaHost || looksUkrainianText(`${next.title} ${next.description}`)) {
              next = { ...next, currency: "UAH" };
            }
          }
        }
        return next;
      };

      const enhanceRecipeWithAi = async (
        current: LinkMetadata,
        rawUrl: string,
        pageText?: string,
      ): Promise<LinkMetadata> => {
        const sanitized: LinkMetadata = {
          ...current,
          image_url: cleanPreviewImage(current.image_url),
        };
        if (!hasGeminiKey()) return sanitized;
        const sourceText = (
          pageText ||
          sanitized.description ||
          sanitized.title
        ).trim();
        const existingIngredients = sanitized.ingredients || [];
        const existingInstructions = sanitized.instructions || [];
        const sampleText = [
          sanitized.title,
          ...existingIngredients.slice(0, 4),
          ...existingInstructions.slice(0, 2),
        ].join(" ");
        const needsAi =
          existingIngredients.length === 0 ||
          existingInstructions.length === 0 ||
          !looksUkrainianText(sampleText) ||
          !sanitized.recipe_category ||
          sanitized.title.length > 65 ||
          /[#|•]/.test(sanitized.title);
        if (!needsAi) return sanitized;
        if (
          sourceText.length < 15 &&
          !existingIngredients.length &&
          !existingInstructions.length
        ) {
          return sanitized;
        }
        const ai = await parseRecipeTextWithGemini({
          url: rawUrl,
          title: sanitized.title,
          text: sourceText,
          existingIngredients,
          existingInstructions,
          signal,
        });
        if (!ai) return sanitized;
        return {
          ...sanitized,
          title: ai.title || sanitized.title,
          description: ai.description || sanitized.description,
          ingredients: ai.ingredients.length
            ? ai.ingredients
            : sanitized.ingredients,
          instructions: ai.instructions.length
            ? ai.instructions
            : sanitized.instructions,
          base_servings: ai.base_servings ?? sanitized.base_servings ?? null,
          total_time_minutes:
            ai.total_time_minutes ?? sanitized.total_time_minutes ?? null,
          recipe_category:
            ai.recipe_category ?? sanitized.recipe_category ?? null,
        };
      };

      const host = new URL(url).hostname;
      let metadata = parseMetadata("<html></html>", url, kind);
      if (kind === "movie" && query?.trim()) {
        const enriched = await enrichMovie(
          metadata,
          read,
          query.trim(),
          movieOpts(),
        );
        return polishMovieFinal(enriched, url, { title: query.trim() });
      }
      const directImdbId = kind === "movie" ? imdbIdFromUrl(url) : "";
      if (kind === "movie" && directImdbId) {
        try {
          const imdbRaw = JSON.parse(
            (
              await read(
                `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(directImdbId)}.json`,
              )
            ).html,
          ) as {
            d?: Array<{
              id?: string;
              l?: string;
              q?: string;
              qid?: string;
              y?: number;
              i?: { imageUrl?: string };
            }>;
          };
          const item =
            imdbRaw.d?.find((entry) => entry.id === directImdbId) ??
            imdbRaw.d?.[0];
          const imdbTitle = String(item?.l || "").trim();
          if (imdbTitle) {
            const kindLabel = String(item?.q || item?.qid || "").toLowerCase();
            const isTv = /series|miniseries|mini|tv/i.test(kindLabel);
            const rawImg = String(item?.i?.imageUrl || "");
            const sizedImg = rawImg.includes("._V1_.")
              ? rawImg.replace("._V1_.", "._V1_UX600_.")
              : rawImg;
            const itemYear =
              typeof item?.y === "number" && item.y >= 1900 && item.y <= 2035
                ? item.y
                : null;
            const seed: LinkMetadata = {
              ...metadata,
              title: imdbTitle.slice(0, 160),
              alternate_title: imdbTitle.slice(0, 160),
              year: itemYear,
              image_url: cleanPreviewImage(sizedImg),
              provider: "IMDb",
            };
            const enriched = await enrichMovie(
              seed,
              read,
              imdbTitle,
              movieOpts({ imdbId: directImdbId, preferSeries: isTv }),
            );
            return polishMovieFinal(enriched, url, { title: imdbTitle });
          }
        } catch {
          /* Fall back to standard movie resolution below. */
        }
      }
      if (kind === "recipe" && /(^|\.)tiktok\.com$/.test(host)) {
        try {
          const page = await read(url);
          const target = resolveTikTokUrl(page.url, page.html) || page.url;
          metadata = parseMetadata(page.html, target, kind);
          const parsed = tiktokRecipeCaption(
            tiktokMetadata(page.html, target, metadata),
          );
          return enhanceRecipeWithAi(
            parsed,
            target,
            parsed.description || extractPageText(page.html, 3500),
          );
        } catch (error) {
          const target = resolveTikTokUrl(
            (error as { sourceUrl?: string }).sourceUrl || url,
          );
          if (target) {
            const value = JSON.parse(
              (
                await read(
                  `https://www.tiktok.com/oembed?url=${encodeURIComponent(target)}`,
                )
              ).html,
            );
            const title = String(value.title || "").trim();
            const parsed = tiktokRecipeCaption({
              ...metadata,
              source_url: target,
              title: title.slice(0, 160) || metadata.title,
              description: String(value.description || title).slice(0, 1000),
              image_url:
                cleanPreviewImage(value.thumbnail_url || "") ||
                metadata.image_url,
              provider: "TikTok",
            });
            return enhanceRecipeWithAi(parsed, target, parsed.description);
          }
          throw error;
        }
      }
      if (
        kind === "recipe" &&
        /(^|\.)(youtube\.com|youtu\.be)$/.test(host)
      ) {
        let pageText = "";
        try {
          const page = await read(url);
          metadata = parseMetadata(page.html, page.url, kind);
          pageText = extractPageText(page.html, 4000);
        } catch {
          /* Fall back to oEmbed below. */
        }
        try {
          const value = JSON.parse(
            (
              await read(
                `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
              )
            ).html,
          );
          const oembedTitle = String(value.title || "").trim();
          metadata = {
            ...metadata,
            title: (oembedTitle || metadata.title).slice(0, 160),
            image_url:
              cleanPreviewImage(value.thumbnail_url || "") ||
              cleanPreviewImage(metadata.image_url),
            provider: "YouTube",
          };
        } catch {
          /* Keep parsed metadata if oEmbed fails. */
        }
        return enhanceRecipeWithAi(
          metadata,
          metadata.source_url || url,
          [metadata.description, pageText].filter(Boolean).join("\n"),
        );
      }
      if (
        kind === "movie" &&
        /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/.test(host)
      ) {
        let target = url;
        if (host.endsWith("tiktok.com")) {
          try {
            const page = await read(url);
            target = resolveTikTokUrl(page.url, page.html) || page.url;
            metadata = tiktokMetadata(
              page.html,
              target,
              parseMetadata(page.html, target, kind),
            );
          } catch (error) {
            target =
              resolveTikTokUrl(
                (error as { sourceUrl?: string }).sourceUrl || url,
              ) || url;
            metadata = { ...metadata, source_url: target, provider: "TikTok" };
          }
        }
        const endpoint = host.includes("tiktok")
          ? "https://www.tiktok.com/oembed"
          : host.includes("vimeo")
            ? "https://vimeo.com/api/oembed.json"
            : "https://www.youtube.com/oembed";
        const oembedQuery = host.includes("tiktok")
          ? `${endpoint}?url=${encodeURIComponent(target)}`
          : `${endpoint}?url=${encodeURIComponent(target)}&format=json`;
        try {
          const value = JSON.parse((await read(oembedQuery)).html);
          const oembedTitle = String(value.title || "").trim();
          const oembedDesc = String(value.description || "").trim();
          const rawVideoTitle = (oembedTitle || metadata.title).slice(0, 160);
          const rawVideoDesc = (
            oembedDesc ||
            metadata.description ||
            oembedTitle
          ).slice(0, 1000);
          metadata = {
            ...metadata,
            source_url: target || metadata.source_url,
            title: isGenericTikTokTitle(rawVideoTitle) ? "" : rawVideoTitle,
            description:
              isGenericTikTokTitle(rawVideoDesc) ||
              isJunkMovieTitle(rawVideoDesc, target || url)
                ? ""
                : rawVideoDesc,
            image_url:
              cleanPreviewImage(value.thumbnail_url || "") ||
              cleanPreviewImage(metadata.image_url),
            provider: host.includes("tiktok") ? "TikTok" : metadata.provider,
          };
        } catch {
          /* Offer a title search if the video provider refuses access. */
        }
        if (!metadata.title.trim() && !metadata.description.trim()) {
          return {
            ...metadata,
            title: "",
            description: "",
            movie_query: "",
            candidates: [],
          };
        }
        const enriched = await enrichMovie(metadata, read, undefined, movieOpts());
        return enhanceMovieWithAi(enriched, target || url);
      }
      if (kind === "movie") {
        try {
          const page = await read(url);
          metadata = parseMetadata(page.html, page.url, kind);
          const pageText = extractPageText(page.html, 2000);
          const finalUrl = page.url || url;
          const preferSeries = isSeriesUrl(finalUrl) ? true : undefined;
          const isSocialHost =
            /(?:^|\.)(threads\.com|threads\.net|instagram\.com|youtube\.com|youtu\.be|vimeo\.com|tiktok\.com)$/i.test(
              new URL(finalUrl).hostname,
            );
          if (
            (isSocialHost || isSocialAuthorTitle(metadata.title)) &&
            hasGeminiKey()
          ) {
            if (
              !metadata.description.trim() &&
              !pageText.trim() &&
              isSocialAuthorTitle(metadata.title)
            ) {
              return {
                ...metadata,
                title: "",
                description: "",
                movie_query: "",
                candidates: [],
              };
            }
            return enhanceMovieWithAi(metadata, finalUrl, pageText, {
              preferSeries,
            });
          }
          const enriched = await enrichMovie(
            metadata,
            read,
            undefined,
            movieOpts({ preferSeries }),
          );
          if (enriched.metadata_url && cleanPreviewImage(enriched.image_url)) {
            return polishMovieFinal(enriched, finalUrl);
          }
          return enhanceMovieWithAi(enriched, finalUrl, pageText, {
            preferSeries,
          });
        } catch {
          const guesses = movieTitleFromUrl(url);
          const urlYear = movieYearFromUrl(url);
          const preferSeries = isSeriesUrl(url);
          const merged: NonNullable<typeof metadata.candidates> = [];
          let firstMatched: typeof metadata | null = null;
          for (const guess of guesses.slice(0, 2)) {
            const enriched = await enrichMovie(
              { ...metadata, title: guess, year: urlYear },
              read,
              guess,
              movieOpts({ preferSeries: preferSeries || undefined }),
            );
            if (enriched.metadata_url) {
              return polishMovieFinal(enriched, url, { title: guess });
            }
            if (!firstMatched && enriched.candidates?.length) {
              firstMatched = enriched;
            }
            for (const item of enriched.candidates || []) {
              if (!merged.some((existing) => existing.url === item.url))
                merged.push(item);
            }
          }
          if (hasGeminiKey()) {
            const aiResolved = await enhanceMovieWithAi(
              firstMatched ?? {
                ...metadata,
                title: guesses[0] || "",
                year: urlYear,
              },
              url,
              undefined,
              { preferSeries: preferSeries || undefined },
            );
            if (
              aiResolved.metadata_url ||
              (aiResolved.title && aiResolved.title !== (guesses[0] || ""))
            ) {
              return aiResolved;
            }
          }
          if (firstMatched?.metadata_url) return firstMatched;
          merged.sort((a, b) => {
            if (preferSeries) {
              const diff =
                Number(isSeriesCandidate(b)) - Number(isSeriesCandidate(a));
              if (diff !== 0) return diff;
            }
            return (b.year ?? 0) - (a.year ?? 0);
          });
          return {
            ...metadata,
            title: guesses[0] || "",
            year: urlYear,
            movie_query: guesses[0] || "",
            candidates: merged.slice(0, 5),
          };
        }
      }
      if (kind === "wish") {
        try {
          const page = await read(url);
          metadata = parseMetadata(page.html, page.url, kind);
          const pageText = extractPageText(page.html, 3500);
          return enhanceWishWithAi(metadata, page.url || url, pageText);
        } catch (error) {
          if (hasGeminiKey()) {
            const fallback = await enhanceWishWithAi(metadata, url);
            if (fallback.title && fallback.title !== metadata.title) {
              return fallback;
            }
          }
          throw error;
        }
      }
      const page = await read(url);
      metadata = parseMetadata(page.html, page.url, kind);
      if (kind === "recipe") {
        metadata = parseArticleRecipe(page.html, metadata);
        const pageText = extractPageText(page.html, 4500);
        metadata = await enhanceRecipeWithAi(
          metadata,
          page.url || url,
          pageText,
        );
      }
      return metadata;
    },
  }),
);
