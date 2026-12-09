# 67 goals

Make it happen.

A private visual goal board with six ways to track progress, Arabic and English interfaces, and a history of achievements.

## Local development

Requires Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the Vite URL with `/?demo` for a labelled demo. Demo changes live in this browser and remain available in the current tab across reloads. Open `/?demo=off` to leave it. The demo is compiled out of production builds.

```sh
npm run build
npm test
npx playwright install chromium
npm run test:e2e
```

The Vitest integration suite uses a disposable Miniflare D1 database and R2 bucket. Playwright runs Chromium in desktop and mobile configurations and saves screenshots in `test-results`.

## Project layout

| Path | Responsibility |
| --- | --- |
| `src/` | React interface, shared measurement logic and API client |
| `worker/` | Worker API, validation, authentication and storage |
| `functions/api/` | Same-origin Pages proxy |
| `migrations/` | D1 SQL migrations |
| `public/` | PWA assets and Pages security headers |
| `tests/` | Unit, storage integration and browser tests |

See [architecture](docs/ARCHITECTURE.md), [deployment](docs/DEPLOYMENT.md), [database](docs/DATABASE.md) and [implementation status](docs/IMPLEMENTATION_STATUS.md).
