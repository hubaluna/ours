import { describe, expect, it, vi } from "vitest";
import {
  MIN_AI_CATEGORY_CONFIDENCE,
  callGeminiJson,
  extractJsonFromGeminiText,
  isJunkMovieTitle,
  isThinMovieDescription,
  looksUkrainianText,
  normalizeUkrainianGenres,
  pickConfidentCategory,
} from "../supabase/functions/_shared/gemini";
import {
  extractPageText,
  isBadImageUrl,
  parseMetadata,
} from "../supabase/functions/_shared/metadata";

describe("Gemini helpers", () => {
  it("extracts JSON from plain and markdown-fenced responses", () => {
    expect(
      extractJsonFromGeminiText('{"category_id":"groceries","confidence":0.92}'),
    ).toEqual({ category_id: "groceries", confidence: 0.92 });

    expect(
      extractJsonFromGeminiText(
        '```json\n{"category_id":"coffee","confidence":0.88}\n```',
      ),
    ).toEqual({ category_id: "coffee", confidence: 0.88 });

    expect(extractJsonFromGeminiText("not json at all")).toBeNull();
  });

  it("only accepts AI category when confidence >= 0.85 and id is allowed", () => {
    const allowed = new Set(["groceries", "coffee", "transport"]);

    expect(MIN_AI_CATEGORY_CONFIDENCE).toBe(0.85);
    expect(
      pickConfidentCategory(
        { category_id: "groceries", confidence: 0.91 },
        allowed,
      ),
    ).toBe("groceries");
    expect(
      pickConfidentCategory(
        { category_id: "groceries", confidence: 0.85 },
        allowed,
      ),
    ).toBe("groceries");
    expect(
      pickConfidentCategory(
        { category_id: "groceries", confidence: 0.84 },
        allowed,
      ),
    ).toBeNull();
    expect(
      pickConfidentCategory(
        { category_id: "unknown_cat", confidence: 0.99 },
        allowed,
      ),
    ).toBeNull();
    expect(
      pickConfidentCategory({ category_id: null, confidence: 0.95 }, allowed),
    ).toBeNull();
  });

  it("normalizes Ukrainian movie genres and detects thin or foreign descriptions", () => {
    expect(
      normalizeUkrainianGenres([
        "комедія",
        "Драма",
        "комедія",
        "трилер",
        "бойовик",
        "пригоди",
      ]),
    ).toEqual(["Комедія", "Драма", "Трилер", "Бойовик"]);

    expect(looksUkrainianText("Світлотінь")).toBe(true);
    expect(looksUkrainianText("Chiaroscuro (TV Series)")).toBe(false);

    expect(isThinMovieDescription("Серіал · Іван, Марія")).toBe(true);
    expect(
      isThinMovieDescription(
        "A dark comedy about two brothers trying to save their restaurant.",
      ),
    ).toBe(true);
    expect(
      isThinMovieDescription(
        "Історія про двох друзів, які відкривають маленьку кав'ярню у центрі Львова й потрапляють у вир несподіваних пригод.",
      ),
    ).toBe(false);
  });

  it("filters junk image URLs, extracts page text, and parses Ukrainian prices", () => {
    expect(isBadImageUrl("https://shop.ua/assets/site-logo.png")).toBe(true);
    expect(isBadImageUrl("https://shop.ua/favicon.ico")).toBe(true);
    expect(isBadImageUrl("https://shop.ua/img/icon.svg")).toBe(true);
    expect(isBadImageUrl("https://cdn.shop.ua/products/kettle-1200.jpg")).toBe(
      false,
    );

    const html = `
      <html>
        <head>
          <title>Електрочайник Bosch | ROZETKA</title>
          <meta property="og:image" content="https://shop.ua/assets/logo.png" />
          <meta itemprop="price" content="1 999,50" />
          <meta itemprop="priceCurrency" content="UAH" />
        </head>
        <body>
          <nav>Меню сайту</nav>
          <main>
            <img src="https://cdn.shop.ua/products/kettle-1200.jpg" alt="Чайник" />
            <p>Тихий електрочайник об'ємом 1.7 л зі сталевим корпусом.</p>
          </main>
          <script>window.__noise = 123;</script>
        </body>
      </html>
    `;
    const meta = parseMetadata(html, "https://shop.ua/kettle", "wish");
    expect(meta.image_url).toBe("https://cdn.shop.ua/products/kettle-1200.jpg");
    expect(meta.price).toBe(1999.5);
    expect(meta.currency).toBe("UAH");

    const text = extractPageText(html, 500);
    expect(text).toContain("Тихий електрочайник");
    expect(text).not.toContain("Меню сайту");
    expect(text).not.toContain("__noise");
  });

  it("rejects video IDs, share tokens, and platform placeholders as movie titles", () => {
    expect(isJunkMovieTitle("")).toBe(true);
    expect(isJunkMovieTitle("7706960739558329607")).toBe(true);
    expect(isJunkMovieTitle("TikTok")).toBe(true);
    expect(
      isJunkMovieTitle(
        "DggSlIpCK6l",
        "https://www.threads.com/@zirka.nailroom/post/DggSlIpCK6l",
      ),
    ).toBe(true);
    expect(
      isJunkMovieTitle(
        "BBO35AI2ZA",
        "https://www.threads.com/share/BBO35AI2ZA",
      ),
    ).toBe(true);
    expect(
      isJunkMovieTitle("tt37214564", "https://www.imdb.com/title/tt37214564/"),
    ).toBe(true);

    expect(
      isJunkMovieTitle(
        "Interstellar",
        "https://uakino.best/filmy/123-interstellar.html",
      ),
    ).toBe(false);
    expect(isJunkMovieTitle("Світлотінь")).toBe(false);
    expect(isJunkMovieTitle("Ведмідь")).toBe(false);
  });

  it("falls back across Gemini models on transient errors and unwraps array payloads", async () => {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("Deno", {
      env: { get: (k: string) => (k === "GEMINI_API_KEY" ? "test-key" : "") },
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        const body = JSON.parse(String(init?.body ?? "{}")) as Record<
          string,
          unknown
        >;
        calls.push({ url: u, body });
        if (calls.length === 1) {
          throw new Error("network timeout");
        }
        if (calls.length === 2) {
          return new Response("busy", { status: 503 });
        }
        return Response.json({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: "thinking..." },
                  { text: JSON.stringify([{ title: "Світлотінь", year: 2026 }]) },
                ],
              },
            },
          ],
        });
      }),
    );
    try {
      const result = await callGeminiJson<{ title: string; year: number }>({
        prompt: "test",
        timeoutMs: 1000,
      });
      expect(result).toEqual({ title: "Світлотінь", year: 2026 });
      expect(calls).toHaveLength(3);
      expect(calls[0].url).toContain("gemini-helium");
      expect(
        (calls[0].body.generationConfig as Record<string, unknown>)
          .thinkingConfig,
      ).toEqual({ thinkingLevel: "MINIMAL" });
      expect(calls[1].url).toContain("gemini-3.5-flash-lite");
      expect(
        (calls[1].body.generationConfig as Record<string, unknown>)
          .thinkingConfig,
      ).toBeUndefined();
      expect(calls[2].url).toContain("gemini-flash-lite-latest");
      expect(
        (calls[2].body.generationConfig as Record<string, unknown>)
          .thinkingConfig,
      ).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
