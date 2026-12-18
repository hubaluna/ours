import type { Data } from "./types";
import { kyivDate } from "./utils";
export const DEMO_USER = "demo-anna",
  DEMO_COUPLE = "demo-couple";
export function createDemo(): Data {
  const now = new Date().toISOString(),
    today = kyivDate();
  const future = (days: number) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return kyivDate(d);
  };
  return {
    mealPlan: [],
    menuExcludedKeys: [],
    pantry: [],
    recipes: [],
    profiles: [
      { id: DEMO_USER, name: "Анна", avatar_path: null },
      { id: "demo-mark", name: "Марк", avatar_path: null },
    ],
    shopping: [
      ["Молоко", 1, "л", "Молочне"],
      ["Яйця", 10, "шт.", "Інше"],
      ["Сир", 200, "г", "Молочне"],
      ["Хліб", 1, "шт.", "Хліб і випічка"],
      ["Куряче філе", 1, "кг", "М’ясо, риба та яйця"],
    ].map(([name, quantity, unit, category], i) => ({
      id: `item-${i}`,
      couple_id: DEMO_COUPLE,
      name: String(name),
      quantity: Number(quantity),
      unit: String(unit),
      category: String(category),
      price: null,
      added_by: i % 2 ? "demo-mark" : DEMO_USER,
      purchased: false,
      session_id: null,
      created_at: now,
    })),
    movies: [
      {
        id: "movie-1",
        couple_id: DEMO_COUPLE,
        title: "Інтерстеллар",
        year: 2014,
        genres: "Фантастика · Пригоди",
        description:
          "Подорож за межі знайомого світу — і нагадування про те, що нас поєднує.",
        url: "https://www.youtube.com/watch?v=zSWdZVtXT7E",
        poster_url: "",
        status: "planned",
        added_by: "demo-mark",
        created_at: now,
      },
      {
        id: "movie-2",
        couple_id: DEMO_COUPLE,
        title: "Душа",
        year: 2020,
        genres: "Анімація · Драма",
        description: "Іноді найважливіше ховається у звичайному дні.",
        url: "",
        poster_url: "",
        status: "planned",
        added_by: DEMO_USER,
        created_at: now,
      },
    ],
    activities: [
      {
        id: "activity-1",
        couple_id: DEMO_COUPLE,
        actor_id: "demo-mark",
        kind: "movies",
        action: "added",
        entity_id: "movie-1",
        title: "Інтерстеллар",
        created_at: now,
      },
      {
        id: "activity-2",
        couple_id: DEMO_COUPLE,
        actor_id: "demo-mark",
        kind: "shopping",
        action: "added",
        entity_id: "item-1",
        title: "Яйця",
        created_at: now,
      },
      {
        id: "activity-3",
        couple_id: DEMO_COUPLE,
        actor_id: "demo-mark",
        kind: "wishes",
        action: "added",
        entity_id: "wish-3",
        title: "Кавові аксесуари",
        created_at: now,
      },
    ],
    reads: [],
    sessions: [],
    wishes: [
      {
        id: "wish-1",
        couple_id: DEMO_COUPLE,
        owner_id: DEMO_USER,
        name: "Навушники для улюбленої музики",
        price: 12999,
        url: "",
        priority: "Мрія",
        note: "Бездротові навушники з шумозаглушенням. У теплому білому кольорі.",
        image_url: "",
        image_path: "illustration:headphones",
        is_private: false,
        size: "",
        created_at: now,
      },
      {
        id: "wish-2",
        couple_id: DEMO_COUPLE,
        owner_id: DEMO_USER,
        name: "Книга для повільних вихідних",
        price: 680,
        url: "",
        priority: "Дуже хочу",
        note: "Щось про маленькі радощі щодня.",
        image_url: "",
        image_path: "illustration:book",
        is_private: false,
        size: "",
        created_at: now,
      },
      {
        id: "wish-3",
        couple_id: DEMO_COUPLE,
        owner_id: "demo-mark",
        name: "Кавові аксесуари",
        price: 2400,
        url: "",
        priority: "Дуже хочу",
        note: "Кавові аксесуари для нашої кухні.",
        image_url: "",
        image_path: "illustration:coffee",
        is_private: false,
        size: "",
        created_at: now,
      },
      {
        id: "wish-4",
        couple_id: DEMO_COUPLE,
        owner_id: DEMO_USER,
        name: "Теплий светр",
        price: 2100,
        url: "https://example.com/sweater",
        priority: "Просто хочу",
        note: "М’який светр на осінь.",
        image_url: "",
        image_path: "illustration:sweater",
        is_private: true,
        size: "M",
        created_at: now,
      },
    ],
    reservations: [],
    events: [
      {
        id: "event-1",
        couple_id: DEMO_COUPLE,
        title: "Вечір кіно",
        date: today,
        time: "19:00",
        all_day: false,
        location: "Вдома, під пледом",
        description: "Обрати фільм і не забути попкорн.",
        category: "Побачення",
        created_by: DEMO_USER,
        created_at: now,
      },
      {
        id: "event-2",
        couple_id: DEMO_COUPLE,
        title: "Спільна прогулянка",
        date: future(2),
        time: "17:00",
        all_day: false,
        location: "Улюблений парк",
        description: "Без поспіху та зайвих планів.",
        category: "Побачення",
        created_by: "demo-mark",
        created_at: now,
      },
      {
        id: "event-3",
        couple_id: DEMO_COUPLE,
        title: "Маленька подорож",
        date: future(9),
        time: null,
        all_day: true,
        location: "Львів",
        description: "Наші вихідні в іншому місті.",
        category: "Поїздка",
        created_by: DEMO_USER,
        created_at: now,
      },
    ],
    plants: [],
    plantCare: [],
    recipeFavorites: [],
    recipeCooks: [],
    history: [],
    budgetCategories: [],
    budgetTransactions: [
      {
        id: "demo-tx-1",
        couple_id: DEMO_COUPLE,
        user_id: DEMO_USER,
        kind: "expense",
        amount: 640,
        merchant: "Сільпо",
        note: "Продукти на тиждень",
        category_key: "groceries",
        status: "confirmed",
        source: "manual",
        is_private: false,
        card_label: "Monobank",
        occurred_on: today,
        occurred_at: now,
        created_at: now,
        updated_at: now,
      },
      {
        id: "demo-tx-2",
        couple_id: DEMO_COUPLE,
        user_id: "demo-mark",
        kind: "expense",
        amount: 320,
        merchant: "Diletant",
        note: "Кава та сніданок",
        category_key: "restaurants",
        status: "confirmed",
        source: "manual",
        is_private: false,
        card_label: "Monobank",
        occurred_on: today,
        occurred_at: now,
        created_at: now,
        updated_at: now,
      },
      {
        id: "demo-tx-3",
        couple_id: DEMO_COUPLE,
        user_id: DEMO_USER,
        kind: "income",
        amount: 24000,
        merchant: "Зарплата",
        note: "Демо-дохід",
        category_key: "salary",
        status: "confirmed",
        source: "manual",
        is_private: false,
        card_label: "",
        occurred_on: today,
        occurred_at: now,
        created_at: now,
        updated_at: now,
      },
    ],
    budgetMerchantRules: [
      {
        id: "rule-1",
        couple_id: DEMO_COUPLE,
        merchant_pattern: "Сільпо",
        normalized_pattern: "сільпо",
        category_key: "groceries",
        kind: "expense",
        created_by: DEMO_USER,
        created_at: now,
      },
      {
        id: "rule-2",
        couple_id: DEMO_COUPLE,
        merchant_pattern: "Diletant",
        normalized_pattern: "diletant",
        category_key: "restaurants",
        kind: "expense",
        created_by: "demo-mark",
        created_at: now,
      },
    ],
    budgetSettings: [
      {
        user_id: DEMO_USER,
        couple_id: DEMO_COUPLE,
        share_income_with_partner: false,
        updated_at: now,
      },
    ],
    budgetRecurring: [],
    personalTasks: [],
  };
}
export function readDemo(): Data {
  try {
    const saved = localStorage.getItem("ours-demo-v1");
    if (saved) {
      const data = JSON.parse(saved) as Data & { places?: unknown };
      delete data.places;
      if (
        [
          "profiles",
          "shopping",
          "sessions",
          "wishes",
          "reservations",
          "events",
          "history",
        ].every((key) => Array.isArray(data[key as keyof Data]))
      ) {
        const budgetTransactions = Array.isArray(data.budgetTransactions)
          ? data.budgetTransactions
          : createDemo().budgetTransactions;
        return {
          ...data,
          mealPlan: Array.isArray(data.mealPlan) ? data.mealPlan : [],
          menuExcludedKeys: Array.isArray(data.menuExcludedKeys)
            ? data.menuExcludedKeys
            : [],
          pantry: Array.isArray(data.pantry) ? data.pantry : [],
          recipes: Array.isArray(data.recipes) ? data.recipes : [],
          plants: Array.isArray(data.plants) ? data.plants : [],
          plantCare: Array.isArray(data.plantCare) ? data.plantCare : [],
          recipeFavorites: Array.isArray(data.recipeFavorites)
            ? data.recipeFavorites
            : [],
          recipeCooks: Array.isArray(data.recipeCooks) ? data.recipeCooks : [],
          movies: Array.isArray(data.movies)
            ? data.movies
            : createDemo().movies,
          activities: Array.isArray(data.activities)
            ? data.activities
            : createDemo().activities,
          reads: Array.isArray(data.reads) ? data.reads : [],
          budgetCategories: Array.isArray(data.budgetCategories)
            ? data.budgetCategories
            : [],
          budgetTransactions,
          budgetMerchantRules: Array.isArray(data.budgetMerchantRules)
            ? data.budgetMerchantRules
            : createDemo().budgetMerchantRules,
          budgetSettings: Array.isArray(data.budgetSettings)
            ? data.budgetSettings
            : createDemo().budgetSettings,
          budgetRecurring: Array.isArray(data.budgetRecurring)
            ? data.budgetRecurring
            : [],
          personalTasks: Array.isArray(data.personalTasks)
            ? data.personalTasks
            : [],
          wishes: data.wishes.map((w) => ({
            ...w,
            image_url: w.image_url ?? "",
            is_private: w.is_private ?? false,
            fulfilled: w.fulfilled ?? false,
            size: w.size ?? "",
          })),
        };
      }
    }
  } catch {
    /* reset invalid demo */
  }
  return createDemo();
}
