# ours

- **Стек**: React 19 + TypeScript (strict) + Vite + Tailwind CSS v4 + Motion + Zod + Supabase. Хостинг: GitHub Pages (`https://hubaluna.github.io/ours/`).
- **Мова UI**: Українська, валюта ₴, часовий пояс `Europe/Kyiv`.
- **Команди**:
  - `npm run dev` — локальний сервер (`:3000`)
  - `npm run build` — `tsc -b && vite build`
  - `npm run lint` — ESLint
  - `npm run test` — Vitest unit-тести
  - `npm run test:e2e` — Playwright E2E
  - `npm run format` — Prettier
- **Правила**: Залежності зафіксовані в `package.json`/`package-lock.json`. Після змін запускати `npm run lint && npm run test && npm run build`.
