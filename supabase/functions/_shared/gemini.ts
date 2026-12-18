export const MIN_AI_CATEGORY_CONFIDENCE = 0.85;

const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";
const DEFAULT_TEXT_MODEL = "gemini-helium";
const DEFAULT_VISION_MODEL = "gemini-helium";
const FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"];

function supportsMinimalThinking(modelName: string): boolean {
  return modelName === "gemini-helium" || modelName === "gemini-4-helium";
}

export type GeminiCategoryOption = {
  id: string;
  name: string;
};

export function hasGeminiKey(): boolean {
  try {
    return Boolean(Deno.env.get("GEMINI_API_KEY")?.trim());
  } catch {
    return false;
  }
}

export function extractJsonFromGeminiText(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function pickConfidentCategory(
  result: { category_id?: unknown; confidence?: unknown } | null | undefined,
  allowedIds: ReadonlySet<string>,
  minConfidence = MIN_AI_CATEGORY_CONFIDENCE,
): string | null {
  if (!result || typeof result !== "object") return null;
  const id = typeof result.category_id === "string" ? result.category_id.trim() : "";
  const confidence = Number(result.confidence);
  if (!id || !Number.isFinite(confidence) || confidence < minConfidence) {
    return null;
  }
  return allowedIds.has(id) ? id : null;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function callGeminiJson<T>({
  prompt,
  imageBase64,
  imageMimeType,
  model,
  thinkingLevel = "MINIMAL",
  timeoutMs = 12_000,
  signal,
}: {
  prompt: string;
  imageBase64?: string;
  imageMimeType?: string;
  model?: string;
  thinkingLevel?: "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<T | null> {
  let apiKey: string;
  try {
    apiKey = Deno.env.get("GEMINI_API_KEY")?.trim() ?? "";
  } catch {
    return null;
  }
  if (!apiKey) return null;

  const chosenModel =
    model ?? (imageBase64 ? DEFAULT_VISION_MODEL : DEFAULT_TEXT_MODEL);

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (imageBase64 && imageMimeType) {
    parts.push({
      inline_data: {
        mime_type: imageMimeType,
        data: imageBase64,
      },
    });
  }

  const modelsToTry = Array.from(new Set([chosenModel, ...FALLBACK_MODELS]));

  for (const activeModel of modelsToTry) {
    if (signal?.aborted) return null;
    const perAttemptTimeout = AbortSignal.timeout(timeoutMs);
    const attemptSignal =
      signal && "any" in AbortSignal
        ? AbortSignal.any([signal, perAttemptTimeout])
        : signal || perAttemptTimeout;
    const generationConfig: Record<string, unknown> = {
      responseMimeType: "application/json",
      temperature: 0.1,
    };
    if (supportsMinimalThinking(activeModel)) {
      generationConfig.thinkingConfig = { thinkingLevel };
    }
    const bodyJson = JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig,
    });
    try {
      const response = await fetch(
        `${GEMINI_API_BASE}/${encodeURIComponent(activeModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: bodyJson,
          signal: attemptSignal,
        },
      );
      if (!response.ok) {
        console.warn(
          `[gemini] HTTP ${response.status} for model ${activeModel}`,
        );
        if (
          response.status === 404 ||
          response.status === 429 ||
          response.status === 500 ||
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504
        ) {
          continue;
        }
        return null;
      }
      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; thought?: boolean }> };
        }>;
      };
      const responseParts = payload.candidates?.[0]?.content?.parts ?? [];
      const nonThoughtParts = responseParts.filter((p) => !p.thought);
      const text = (nonThoughtParts.length ? nonThoughtParts : responseParts)
        .map((p) => p.text ?? "")
        .join("");
      const parsed = extractJsonFromGeminiText(text);
      const unwrapped =
        Array.isArray(parsed) && parsed[0] && typeof parsed[0] === "object"
          ? parsed[0]
          : parsed;
      return unwrapped && typeof unwrapped === "object"
        ? (unwrapped as T)
        : null;
    } catch (err) {
      console.warn(
        `[gemini] request failed for ${activeModel}:`,
        err instanceof Error ? err.message : "unknown",
      );
      if (signal?.aborted) return null;
      continue;
    }
  }
  return null;
}

export async function classifyMerchantWithGemini({
  merchant,
  amount,
  note,
  kind,
  categories,
}: {
  merchant: string;
  amount: number;
  note?: string;
  kind: "expense" | "income";
  categories: GeminiCategoryOption[];
}): Promise<{ categoryId: string; confidence: number } | null> {
  if (!merchant.trim() || !categories.length) return null;
  const allowedIds = new Set(categories.map((c) => c.id));
  const listText = categories.map((c) => `- ${c.id}: ${c.name}`).join("\n");
  const prompt = [
    `You classify a Ukrainian bank/Apple Pay ${kind} transaction into one of the user's categories.`,
    `Merchant: "${merchant.slice(0, 160)}"`,
    `Amount: ${amount} UAH`,
    note ? `Note: "${note.slice(0, 200)}"` : "",
    `Allowed categories (use EXACT id):`,
    listText,
    `Rules:`,
    `- Be STRICT. Only pick a category if you are genuinely confident (>= 0.85) what this merchant is.`,
    `- For ambiguous FOP/ФОП names, generic personal names, unknown abbreviations, or mixed marketplaces (e.g. Rozetka, Prom, Epicentr where item type is unknown), return category_id: null and low confidence.`,
    `- Return JSON ONLY: {"category_id": string | null, "confidence": number}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callGeminiJson<{
    category_id?: string | null;
    confidence?: number;
  }>({
    prompt,
    timeoutMs: 8_000,
  });

  const picked = pickConfidentCategory(res, allowedIds);
  if (!picked) return null;
  return { categoryId: picked, confidence: Number(res?.confidence ?? 0) };
}

export const UKRAINIAN_MOVIE_GENRES = [
  "Драма",
  "Комедія",
  "Трилер",
  "Детектив",
  "Кримінал",
  "Фантастика",
  "Фентезі",
  "Бойовик",
  "Пригоди",
  "Мелодрама",
  "Жахи",
  "Анімація",
  "Документальний",
  "Сімейний",
  "Історичний",
  "Містика",
  "Біографія",
  "Мюзикл",
  "Вестерн",
  "Військовий",
  "Серіал",
] as const;

const UKRAINIAN_GENRE_MAP = new Map<string, string>(
  UKRAINIAN_MOVIE_GENRES.map((g) => [g.toLowerCase(), g]),
);

const ALLOWED_RECIPE_CATEGORIES = new Set([
  "side",
  "protein",
  "salad",
  "main",
]);

const ALLOWED_CURRENCIES = new Set(["UAH", "USD", "EUR", "PLN", "GBP"]);

export function normalizeUkrainianGenres(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = String(item ?? "")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) continue;
    const mapped =
      UKRAINIAN_GENRE_MAP.get(clean.toLowerCase()) ??
      (clean.length <= 32 ? clean[0].toUpperCase() + clean.slice(1) : "");
    if (!mapped) continue;
    const key = mapped.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(mapped);
    if (out.length >= 4) break;
  }
  return out;
}

export function looksUkrainianText(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const cyrillic = (clean.match(/[а-яіїєґА-ЯІЇЄҐ]/g) || []).length;
  const latin = (clean.match(/[a-zA-Z]/g) || []).length;
  if (cyrillic === 0) return false;
  if (latin > cyrillic * 1.5 && cyrillic < 12) return false;
  return true;
}

export function isThinMovieDescription(description: string): boolean {
  const clean = description.trim();
  if (clean.length < 45) return true;
  if (/^(?:Серіал|Фільм|Мультфільм|Мінісеріал)\s*[·•—-]/i.test(clean)) {
    return true;
  }
  if (!looksUkrainianText(clean)) return true;
  return false;
}

export function isJunkMovieTitle(raw: string, url = ""): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return true;
  if (/^\d{4,}$/.test(trimmed)) return true;
  if (/^(?:https?:\/\/|www\.)/i.test(trimmed)) return true;
  if (
    /^(?:tiktok|threads|instagram|youtube|vimeo|facebook|google|cloudflare|make your day|attention required|just a moment|access denied)$/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (url && /^[a-z0-9_-]{8,}$/i.test(trimmed)) {
    const hasIdCue = /\d|_/.test(trimmed);
    if (hasIdCue && url.toLowerCase().includes(trimmed.toLowerCase())) {
      return true;
    }
    try {
      const parsed = new URL(url);
      const isSocial = /(?:^|\.)(threads\.com|threads\.net|instagram\.com|tiktok\.com|youtu\.be|youtube\.com)$/i.test(
        parsed.hostname,
      );
      if (
        isSocial &&
        parsed.pathname.split("/").filter(Boolean).includes(trimmed)
      ) {
        return true;
      }
    } catch {
      /* ignore invalid URL */
    }
  }
  return false;
}

export async function refineMovieWithGemini({
  url,
  title,
  description,
  pageText,
  provider,
  signal,
}: {
  url: string;
  title: string;
  description: string;
  pageText?: string;
  provider?: string;
  signal?: AbortSignal;
}): Promise<{
  title: string;
  original_title: string;
  year: number | null;
  synopsis_uk: string;
  genres: string[];
  is_series: boolean | null;
} | null> {
  const combined = `${title} ${description} ${pageText ?? ""}`.trim();
  const hasUrlSlug = Boolean(url && url.trim().length > 10);
  if (!combined && !hasUrlSlug) return null;
  const prompt = [
    `Identify the exact movie or TV series referenced by this social post / webpage / URL.`,
    `URL: ${url.slice(0, 400)}`,
    provider ? `Provider: ${provider}` : "",
    title ? `Raw title: ${title.slice(0, 240)}` : "",
    description ? `Raw description: ${description.slice(0, 1000)}` : "",
    pageText ? `Page excerpt:\n${pageText.slice(0, 2200)}` : "",
    `Rules:`,
    `- Ignore author/channel/account names in Raw title (for example "Автор (@handle) у додатку Threads", "... on Instagram", "... on TikTok"). Look for the movie or TV series actually recommended or discussed in Raw description / Page excerpt.`,
    `- Strip hashtags, clickbait, SEO/streaming phrases ("дивитися онлайн", "огляд", "трейлер", "1 сезон", "дорама", "всі серії", "назва фільму", "part 1", etc.).`,
    `- NEVER return a video ID, post ID, URL slug token, or number as the movie title. If no specific movie or series is clearly named or identifiable, return empty "title": "".`,
    `- If raw title/description are empty (page blocked), decode the URL slug accurately: convert transliterated Ukrainian/Russian words properly (e.g. "svitlotin" -> "Світлотінь"), strip numeric IDs, season suffixes ("1-sezon"), and file extensions.`,
    `- "title": canonical Ukrainian title (or original if no Ukrainian localization exists). Clean, without year or season suffix.`,
    `- "original_title": original English/native title ONLY if directly stated in the text or accurately known for this exact work — NEVER translate the Ukrainian title literally into English! Return "" if unsure.`,
    `- "year": release year (integer 1900..2035 or null).`,
    `- "is_series": true for TV series / miniseries / dorama / anime series, false for feature films, null if unknown.`,
    `- "synopsis_uk": concise 2-3 sentence plot synopsis in natural Ukrainian (no spoilers, no cast-only filler; empty string if unsure).`,
    `- "genres": 2-4 accurate Ukrainian genres chosen from: ${UKRAINIAN_MOVIE_GENRES.join(", ")}.`,
    `- If no specific movie or series can be identified, return {"title": "", "original_title": "", "year": null, "is_series": null, "synopsis_uk": "", "genres": []}.`,
    `- Return JSON ONLY: {"title": string, "original_title": string, "year": number | null, "is_series": boolean | null, "synopsis_uk": string, "genres": string[]}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callGeminiJson<{
    title?: unknown;
    original_title?: unknown;
    year?: unknown;
    is_series?: unknown;
    synopsis_uk?: unknown;
    genres?: unknown;
  }>({
    prompt,
    timeoutMs: 7_000,
    signal,
  });
  if (!res || typeof res.title !== "string") return null;
  const cleanTitle = res.title.trim().slice(0, 160);
  if (isJunkMovieTitle(cleanTitle, url)) return null;
  const parsedYear = Number(res.year);
  const year =
    Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2035
      ? parsedYear
      : null;
  const rawOrig =
    typeof res.original_title === "string"
      ? res.original_title.trim().slice(0, 160)
      : "";
  const original_title =
    rawOrig &&
    rawOrig.toLowerCase() !== cleanTitle.toLowerCase() &&
    !isJunkMovieTitle(rawOrig, url)
      ? rawOrig
      : "";
  return {
    title: cleanTitle,
    original_title,
    year,
    synopsis_uk:
      typeof res.synopsis_uk === "string"
        ? res.synopsis_uk.trim().slice(0, 460)
        : "",
    genres: normalizeUkrainianGenres(res.genres),
    is_series: typeof res.is_series === "boolean" ? res.is_series : null,
  };
}

export async function polishMovieWithGemini({
  title,
  originalTitle,
  description,
  year,
  genres,
  url,
  rawTitle,
  rawDescription,
  signal,
}: {
  title: string;
  originalTitle?: string;
  description?: string;
  year?: number | null;
  genres?: string[];
  url?: string;
  rawTitle?: string;
  rawDescription?: string;
  signal?: AbortSignal;
}): Promise<{
  title: string;
  synopsis_uk: string;
  genres: string[];
  year: number | null;
} | null> {
  if (!title.trim() && !originalTitle?.trim()) return null;
  const prompt = [
    `Polish and localize this movie/TV series card into clean, natural Ukrainian.`,
    `Current title: ${title.slice(0, 160)}`,
    originalTitle ? `Original title: ${originalTitle.slice(0, 160)}` : "",
    year ? `Year: ${year}` : "",
    genres?.length ? `Current genres: ${genres.join(", ")}` : "",
    description ? `Current description: ${description.slice(0, 800)}` : "",
    rawTitle && rawTitle !== title ? `Source title: ${rawTitle.slice(0, 200)}` : "",
    rawDescription && rawDescription !== description
      ? `Source text: ${rawDescription.slice(0, 800)}`
      : "",
    url ? `Source URL: ${url.slice(0, 300)}` : "",
    `Rules:`,
    `- "title": clean official Ukrainian title of this exact movie/series (no year, no "1 сезон", no "дивитися онлайн"). Keep original only if no Ukrainian title exists.`,
    `- "synopsis_uk": concise, engaging 2-3 sentence plot summary in Ukrainian (100-360 chars), no spoilers, no actor-only lines like "Серіал · ...".`,
    `- "genres": 2-4 accurate Ukrainian genres chosen from: ${UKRAINIAN_MOVIE_GENRES.join(", ")}.`,
    `- "year": release year (integer 1900..2035 or null). Keep the provided year if accurate.`,
    `- Never invent details for an unrelated film.`,
    `- Return JSON ONLY: {"title": string, "synopsis_uk": string, "genres": string[], "year": number | null}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callGeminiJson<{
    title?: unknown;
    synopsis_uk?: unknown;
    genres?: unknown;
    year?: unknown;
  }>({
    prompt,
    timeoutMs: 7_000,
    signal,
  });
  if (!res) return null;
  const parsedYear = Number(res.year);
  return {
    title:
      typeof res.title === "string" && res.title.trim()
        ? res.title.trim().slice(0, 160)
        : title.trim().slice(0, 160),
    synopsis_uk:
      typeof res.synopsis_uk === "string"
        ? res.synopsis_uk.trim().slice(0, 460)
        : "",
    genres: normalizeUkrainianGenres(res.genres),
    year:
      Number.isInteger(parsedYear) && parsedYear >= 1900 && parsedYear <= 2035
        ? parsedYear
        : (year ?? null),
  };
}

export async function refineWishWithGemini({
  url,
  title,
  description,
  pageText,
  rawPrice,
  rawCurrency,
  signal,
}: {
  url: string;
  title: string;
  description: string;
  pageText?: string;
  rawPrice?: number | null;
  rawCurrency?: string;
  signal?: AbortSignal;
}): Promise<{
  title: string;
  description: string;
  price: number | null;
  currency: string;
} | null> {
  const hasAnyContent = Boolean(
    title.trim() || description.trim() || pageText?.trim() || url.trim().length > 12,
  );
  if (!hasAnyContent) return null;
  const prompt = [
    `Extract a clean Ukrainian wishlist item card from this product/shop/social webpage.`,
    `URL: ${url.slice(0, 400)}`,
    title ? `Raw title: ${title.slice(0, 260)}` : "",
    description ? `Raw description: ${description.slice(0, 900)}` : "",
    rawPrice != null ? `Detected price: ${rawPrice} ${rawCurrency || ""}`.trim() : "",
    pageText ? `Page text:\n${pageText.slice(0, 3200)}` : "",
    `Rules:`,
    `- "title": concise, clean Ukrainian product name (brand + model + key detail if relevant). Strip SEO junk ("Купити", "ціна", "відгуки", "доставка", "інтернет-магазин", store names like "| ROZETKA", "- Епіцентр", "- Comfy", "- Prom.ua", article codes). If page text is empty (blocked page), infer a clean human-readable name from the URL slug if possible.`,
    `- "description": short, useful 1-2 sentence Ukrainian summary of what the item is and its key specs/benefits (no delivery/warranty/promo/SEO fluff). Empty string if nothing meaningful is known.`,
    `- "price": current numeric product price (positive number or null). Prefer active/sale price over crossed-out old price. Keep detected price if consistent.`,
    `- "currency": ISO code from [UAH, USD, EUR, PLN, GBP] or "" if unknown. Convert "₴", "грн" -> "UAH"; "$" -> "USD"; "€" -> "EUR"; "zł" -> "PLN"; "£" -> "GBP".`,
    `- Return JSON ONLY: {"title": string, "description": string, "price": number | null, "currency": string}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callGeminiJson<{
    title?: unknown;
    description?: unknown;
    price?: unknown;
    currency?: unknown;
  }>({
    prompt,
    timeoutMs: 9_000,
    signal,
  });
  if (!res) return null;
  const numericPrice = Number(res.price);
  const price =
    res.price !== null &&
    res.price !== "" &&
    Number.isFinite(numericPrice) &&
    numericPrice > 0 &&
    numericPrice < 50_000_000
      ? Math.round(numericPrice * 100) / 100
      : null;
  const rawCur =
    typeof res.currency === "string" ? res.currency.trim().toUpperCase() : "";
  const currency = ALLOWED_CURRENCIES.has(rawCur) ? rawCur : "";
  return {
    title:
      typeof res.title === "string" && res.title.trim()
        ? res.title.trim().slice(0, 160)
        : "",
    description:
      typeof res.description === "string"
        ? res.description.trim().slice(0, 420)
        : "",
    price,
    currency,
  };
}

export async function parseRecipeTextWithGemini({
  url,
  title,
  text,
  existingIngredients,
  existingInstructions,
  signal,
}: {
  url?: string;
  title: string;
  text: string;
  existingIngredients?: string[];
  existingInstructions?: string[];
  signal?: AbortSignal;
}): Promise<{
  title: string;
  description: string;
  ingredients: string[];
  instructions: string[];
  base_servings: number | null;
  total_time_minutes: number | null;
  recipe_category: "side" | "protein" | "salad" | "main" | null;
} | null> {
  const hasPayload = Boolean(
    text.trim() ||
      existingIngredients?.length ||
      existingInstructions?.length,
  );
  if (!hasPayload) return null;
  const prompt = [
    `Parse, clean, and translate this recipe into structured, natural Ukrainian JSON.`,
    url ? `URL: ${url.slice(0, 300)}` : "",
    title ? `Title hint: ${title.slice(0, 180)}` : "",
    existingIngredients?.length
      ? `Pre-parsed ingredients:\n${existingIngredients.slice(0, 50).join("\n")}`
      : "",
    existingInstructions?.length
      ? `Pre-parsed instructions:\n${existingInstructions.slice(0, 30).join("\n")}`
      : "",
    text.trim() ? `Source text:\n${text.slice(0, 4200)}` : "",
    `Rules:`,
    `- Everything MUST be in clean, natural Ukrainian. Translate foreign recipes and convert US/imperial units (cups, oz, lb, tbsp, tsp, °F) to metric ("г", "кг", "мл", "л", "шт.", "ст. л.", "ч. л.", "°C").`,
    `- "title": short appetizing Ukrainian dish name without blogger names, hashtags, or SEO suffixes ("покроковий рецепт з фото").`,
    `- "description": 1 short appetizing Ukrainian sentence describing the dish (max 220 chars).`,
    `- "ingredients": array of clean single-line ingredients with quantities in Ukrainian (e.g. "200 г курячого філе", "2 шт. яйця", "Сіль — за смаком"). Max 50 items.`,
    `- "instructions": array of clear, concise step-by-step instructions in Ukrainian (without numbering prefixes like "1." or "Крок 1:"). Max 30 items.`,
    `- "base_servings": integer 1..12 or null.`,
    `- "total_time_minutes": total cooking + prep time in minutes (integer 1..1440) or null.`,
    `- "recipe_category": one of "side" (гарнір), "protein" (м'ясо або риба), "salad" (салат), "main" (повноцінна страва/суп/паста/піца/випічка/десерт) or null.`,
    `- If the text is clearly not a recipe and has no ingredients, return empty arrays.`,
    `- Return JSON ONLY: {"title": string, "description": string, "ingredients": string[], "instructions": string[], "base_servings": number | null, "total_time_minutes": number | null, "recipe_category": "side" | "protein" | "salad" | "main" | null}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callGeminiJson<{
    title?: unknown;
    description?: unknown;
    ingredients?: unknown;
    instructions?: unknown;
    base_servings?: unknown;
    total_time_minutes?: unknown;
    recipe_category?: unknown;
  }>({
    prompt,
    timeoutMs: 11_000,
    signal,
  });
  if (!res) return null;
  const ingredients = Array.isArray(res.ingredients)
    ? res.ingredients
        .map((x) => String(x ?? "").trim())
        .filter(Boolean)
        .slice(0, 50)
    : [];
  const instructions = Array.isArray(res.instructions)
    ? res.instructions
        .map((x) =>
          String(x ?? "")
            .replace(/^\s*(?:крок\s*)?\d+\s*[.):-]\s*/i, "")
            .trim(),
        )
        .filter(Boolean)
        .slice(0, 30)
    : [];
  if (!ingredients.length && !instructions.length) return null;
  const servings = Number(res.base_servings);
  const minutes = Number(res.total_time_minutes);
  const rawCategory =
    typeof res.recipe_category === "string"
      ? res.recipe_category.trim().toLowerCase()
      : "";
  return {
    title:
      typeof res.title === "string" && res.title.trim()
        ? res.title.trim().slice(0, 160)
        : title.slice(0, 160),
    description:
      typeof res.description === "string"
        ? res.description.trim().slice(0, 300)
        : "",
    ingredients,
    instructions,
    base_servings:
      Number.isInteger(servings) && servings >= 1 && servings <= 12
        ? servings
        : null,
    total_time_minutes:
      Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440
        ? minutes
        : null,
    recipe_category: ALLOWED_RECIPE_CATEGORIES.has(rawCategory)
      ? (rawCategory as "side" | "protein" | "salad" | "main")
      : null,
  };
}

export async function identifyPlantWithGemini({
  imageBase64,
  imageMimeType,
}: {
  imageBase64: string;
  imageMimeType: string;
}): Promise<{
  recognized: boolean;
  name: string;
  species: string;
  confidence: number;
  interval: number;
  light: string;
  notes: string;
} | null> {
  const prompt = [
    `Identify the houseplant in this photo and provide brief Ukrainian care advice.`,
    `Rules:`,
    `- "recognized": true only if you clearly see a plant and confidence >= 0.6.`,
    `- "name": common Ukrainian name (e.g. "Монстера делікатесна", "Фікус Бенджаміна").`,
    `- "species": scientific Latin name.`,
    `- "confidence": number 0..1.`,
    `- "interval": recommended soil-check / watering interval in days (integer 2..30).`,
    `- "light": short Ukrainian lighting label (e.g. "Яскраве розсіяне світло", "Півтінь", "Пряме сонце").`,
    `- "notes": 1-2 short practical care sentences in Ukrainian (use polite "ви" or neutral tone).`,
    `- Return JSON ONLY: {"recognized": boolean, "name": string, "species": string, "confidence": number, "interval": number, "light": string, "notes": string}`,
  ].join("\n");

  const res = await callGeminiJson<{
    recognized?: unknown;
    name?: unknown;
    species?: unknown;
    confidence?: unknown;
    interval?: unknown;
    light?: unknown;
    notes?: unknown;
  }>({
    prompt,
    imageBase64,
    imageMimeType,
    model: DEFAULT_VISION_MODEL,
    timeoutMs: 16_000,
  });
  if (!res || !res.recognized) return null;
  const confidence = Number(res.confidence ?? 0);
  const name = typeof res.name === "string" ? res.name.trim().slice(0, 100) : "";
  const species =
    typeof res.species === "string" ? res.species.trim().slice(0, 120) : "";
  if (!name || confidence < 0.6) return null;
  const intervalRaw = Math.round(Number(res.interval) || 7);
  return {
    recognized: true,
    name,
    species: species || name,
    confidence,
    interval: Math.min(30, Math.max(2, intervalRaw)),
    light: typeof res.light === "string" ? res.light.trim().slice(0, 80) : "",
    notes: typeof res.notes === "string" ? res.notes.trim().slice(0, 400) : "",
  };
}
