# ReachMe Frontend

React 19 + Vite single-page app for both ReachMe users:

- **Reporter pages** (`src/pages/reporter/`): public flow opened from a QR code at `/report/:qrCode`
- **Owner pages** (`src/pages/owner/`): account, dashboard, reports, QR code, and settings

## Commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Development server at http://localhost:5173 (forwards `/api/*` to the backend) |
| `npm run dev:lan` | Same, reachable from a phone on the same Wi-Fi |
| `npm test` | Unit tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run build` | Production build in `dist/` |
| `npm run test:e2e` | Browser end-to-end tests (see the main README) |

## Configuration

Optional `frontend/.env.local` (see `.env.example`):

- `VITE_API_BASE_URL`: API address; leave empty when the API is on the same origin
- `REACHME_API_PROXY_TARGET`: backend address used by the dev server proxy

`VITE_*` values are bundled into the browser code, so never put secrets in them.

See the [main README](../README.md) for setup, deployment, and requirements traceability.
