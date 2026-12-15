# MemVault web workbench

The browser app manages memories, projects and checkpoints on one MemVault instance.
Use **AI Connections** for client setup and endpoint verification, and **Retrieval Playground**
to compare the same project query across supported search modes.

The same build serves public documentation at `/docs`: guides, concepts, configuration,
deployment and an API reference generated from the instance's `/openapi.json`. The
documentation needs no sign-in and shows no instance data. Swagger UI moves to `/docs/swagger`.

## Screenshots

The captured app uses sample records in a disposable MemVault database.

| Page | Screenshot |
|---|---|
| Sign in | [1920 × 1080 light](screenshots/sign-in.png) |
| Overview | [1440 × 900 light](screenshots/overview.png) |
| Memories | [1440 × 900 dark detail](screenshots/memory-detail.png), [390 × 844 light list](screenshots/memories-mobile.png) |
| Projects | [1440 × 900 light](screenshots/projects.png), [1280 × 720 dark detail](screenshots/project-detail.png) |
| Checkpoints | [1440 × 900 light](screenshots/checkpoints.png), [390 × 844 dark detail](screenshots/checkpoint-mobile.png) |
| AI Connections | [1440 × 900 light](screenshots/connections.png) |
| Retrieval Playground | [768 × 1024 dark](screenshots/playground.png) |
| Import & Export | [1280 × 720 dark](screenshots/transfer.png) |
| System Health | [1440 × 900 light](screenshots/health.png) |
| Settings | [390 × 844 dark](screenshots/settings.png) |
| Documentation | [1440 × 900 light guide](screenshots/docs.png), [1440 × 900 dark API reference](screenshots/docs-api.png) |

## Architecture

- Vite builds React and TypeScript into `frontend/dist`. React Router handles app navigation,
  with lazy-loaded page modules. FastAPI serves the browser shell at `/` and known app paths,
  plus fingerprinted, cacheable `/assets`. REST, MCP, health and OpenAPI retain their existing paths.
- `frontend/src/lib/api.ts` defines the typed transport and same-origin requests.
  `frontend/src/lib/session.tsx` validates the instance token against authenticated
  `GET /api/system`. TanStack Query cancels superseded reads and invalidates affected data
  after writes. Signing out clears the session and query cache.
- Feature pages compose shadcn/ui source components using Radix Dialog and Slot, Tailwind,
  Lucide icons, native form controls, React Hook Form and Zod. Design tokens in
  `frontend/src/index.css` provide both themes. Search terms and retrieved content stay in memory.
- PostgreSQL remains the source of truth. Projects are namespaces in the memories table
  and checkpoints are typed memories. Overview counts and timestamps are queried from the
  database. Existing installations use their current schema and pgvector indexes.
- REST and MCP still share `src/memvault/service.py`. The explorer lists records with
  server-side pagination and filters search candidates in SQL. Ranked search exposes up to
  100 backend results and pages within that ranked set. The playground uses the existing
  context compiler, with optional search mode and history switches. With the default hash
  embedder, vector retrieval reflects lexical overlap.
- Stored text and context are rendered as text. The instance token lives in the open tab
  until sign-out, reload or closure. Browser storage holds theme, sidebar, playground defaults
  and optional sample workflow progress. REST authorization uses explicit bearer headers
  without ambient cookies. A same-origin Content Security Policy blocks off-origin requests,
  scripts and framing. Custom MCP endpoints are used for generated configuration. The live
  browser test connects only to the same-origin endpoint and verifies the handshake and tool
  list. Verify tool execution separately inside Claude Code, Cursor or your MCP client.

Claude Code setup follows its [MCP configuration reference](https://code.claude.com/docs/en/mcp).
Hosted clients such as ChatGPT connect through MemVault's OAuth server; the ChatGPT entry on the
AI Connections page lists the steps and generates ChatGPT Project instructions. Settings lists
connected apps and disconnects them. Other clients use the static bearer token over HTTP, or a
direct PostgreSQL connection for local stdio processes.

## Deployment and upgrades

```bash
docker compose up -d
# Build the current checkout instead of pulling the published app:
docker compose up -d --build
# Upgrade a deployment using a published image:
docker compose pull && docker compose up -d
```

Use the existing Compose file and `.env`. Set `MEMVAULT_API_TOKEN`, configure PostgreSQL and
select an embedding provider before the first run. Keep the Compose project name, PostgreSQL
volume and embedding configuration when upgrading. The runtime contains Python and the built
assets. Node is used in the build stage. Take a database backup before upgrading a production
instance.

For a source installation, run `npm --prefix frontend ci` and
`npm --prefix frontend run build` with Node 22 LTS. Start FastAPI from the checkout root
after applying migrations. The API continues to run in environments where the static build
directory is absent.

### Reverse proxies

Serve the complete instance at the root of one HTTPS origin. Add the public hostname to
`MEMVAULT_ALLOWED_HOSTS` for MCP's DNS-rebinding protection. The bundled
[Caddyfile](../deploy/Caddyfile) already proxies the full app and flushes MCP streaming responses.

For Nginx, add a location to the existing TLS server. Preserve the client-facing Host header,
keep the Authorization header, and disable response buffering for MCP. See the
[Nginx proxy module documentation](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_buffering).

```nginx
location / {
    proxy_pass http://127.0.0.1:8000;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Connection "";
    proxy_buffering off;
    client_max_body_size 64m;
}
```

Keep tokens out of proxy logs and avoid logging retrieval query strings. The bundled
Uvicorn process disables request access logs. The REST API caps JSON writes at 8 MiB
or 256 MiB for import. Browser import has a 64 MiB limit, and the importer accepts up
to 5,000 memories in a single request. For larger full-instance backups or for exact
database restoration, use [PostgreSQL backup and restore](../README.md#backups).

## Development and verification

```bash
npm --prefix frontend ci
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix frontend test
```

For hot reload, run `npm --prefix frontend run dev` with a local MemVault API at
`http://127.0.0.1:8000`. Vite proxies REST, MCP and health during development.

Run Playwright against the production static build served from a **disposable** PostgreSQL
and MemVault instance. The tests create sample data. Set `MEMVAULT_TEST_TOKEN` to that instance's
token and set `MEMVAULT_TEST_URL` if it differs from `http://127.0.0.1:8000`.

```bash
cd frontend
npx playwright install chromium
npm run test:e2e
MEMVAULT_VISUAL=1 npm run test:e2e -- visual.spec.ts
```

To use an installed Chrome instead of downloading Playwright's browser, set
`PLAYWRIGHT_CHROME_CHANNEL=chrome` and skip `npx playwright install`. Against a remote
database with high latency, raise `MEMVAULT_EXPECT_TIMEOUT` (milliseconds per assertion) and
`MEMVAULT_VISUAL_TIMEOUT` (milliseconds for the whole screenshot matrix, default 600000).

The screenshot suite uses a fresh test instance and saves a light and dark matrix under
`frontend/test-results/visual/`. `scripts/package-screenshots.ps1`, run from the repository
root, copies the documented subset into `docs/screenshots/`. It captures the actual app against PostgreSQL, plus controlled
loading and failure states for the memory explorer and system health. GitHub Actions runs backend tests and the
stale-fact benchmark, frontend linting and unit tests, and Playwright against the Compose stack.
