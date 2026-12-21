# memvault

**Self-hosted, model-agnostic memory for AI tools, which knows what's current.**

memvault gives Claude, Cursor, ChatGPT-style clients and local models one shared, long-term
memory that you host yourself. It speaks [MCP](https://modelcontextprotocol.io) and REST,
runs on a small VPS with `docker compose up`, and is built around one idea most memory
layers skip:

> Remembering something wrong is worse than forgetting it.

Every memory has a **status**: `proposed`, `verified` or `superseded`. When a fact
changes, the old one is kept as history but never served as current. So when you move
from MySQL to PostgreSQL, the next model you open doesn't confidently tell you you're on MySQL.

```
# Memory context for project 'lms'

## Latest checkpoint (where work stands)
Goal: Ship v2
Done:
- DB migrated
Next steps:
- Deploy

## Current (verified)
- [#3 fact, 2026-12-09] The backend database is PostgreSQL 16; migration completed

## History (superseded - do NOT treat as current)
- [#1 fact, 2026-12-09] The backend database is MySQL 8 -> replaced by #3
```

> Status: **v0.1, early.** The core works and is tested; expect breaking changes.

## Features

- **Status-aware memory**: proposed / verified / superseded, with links to what replaced what
- **Conflict hints**: saving a memory returns similar current memories it may contradict
- **Hybrid search**: Postgres full-text and pgvector, fused with reciprocal rank fusion
- **Context compiler**: a token-bounded, clearly labelled context block per project
- **Checkpoints**: structured handoffs (goal, done, next steps, decisions, open questions)
  so another model can pick up unfinished work
- **Project isolation**: memories are namespaced per project
- **MCP over Streamable HTTP** (remote) or **stdio** (local), plus a REST API
- **Pluggable embeddings**: offline hash (zero setup), any OpenAI-compatible API, or Ollama
- **Your data**: Postgres on your own machine, JSON export, Apache 2.0

## Quick start (local)

Needs Docker with Compose 2.20 or newer.

```bash
git clone https://github.com/Silvokyda/memvault.git
cd memvault
cp .env.example .env
# 1. set MEMVAULT_API_TOKEN and POSTGRES_PASSWORD (openssl rand -hex 32)
# 2. choose your embedding provider now (see below)
docker compose up -d
curl localhost:8000/health
```

This pulls the published image (`ghcr.io/silvokyda/memvault`); use `docker compose up -d --build`
to build from source instead. Open [MemVault](http://localhost:8000/) and sign in with
`MEMVAULT_API_TOKEN`. Use the web app to manage memories and projects, inspect checkpoints,
test retrieval, configure AI clients and transfer JSON backups. The same instance serves
REST at `/api`, documentation at `/docs` (Swagger UI at `/docs/swagger`) and MCP at `/mcp`.

See the [web interface guide and screenshots](docs/frontend.md).

### Choose embeddings before the first start

The vector dimension is fixed when the database is created, so set
`MEMVAULT_EMBEDDING_PROVIDER` and `MEMVAULT_EMBEDDING_DIM` in `.env` before you store anything:

| Provider | Search quality | Needs |
|---|---|---|
| `hash` (default) | keyword-like only | nothing; good for trying memvault out |
| `openai` | semantic | an API key for any OpenAI-compatible endpoint |
| `ollama` | semantic | a local Ollama server; fully offline |

To switch later: export, recreate the database with the new settings, and import.

### Using an external database

Any Postgres with the [pgvector](https://github.com/pgvector/pgvector) extension works,
including free hosted tiers such as Neon and Supabase. In `.env`:

```bash
# empty: don't start the bundled Postgres (use "tls" on a public server)
COMPOSE_PROFILES=
MEMVAULT_DATABASE_URL=postgresql+psycopg://user:password@host/dbname?sslmode=require
```

`POSTGRES_PASSWORD` is then not needed. Use the provider's direct (non-pooled) connection string.

### Run without Docker

Python 3.11+ and a Postgres with pgvector (an external one is easiest). On Windows,
use `py` instead of `python3` and `.venv\Scripts\` instead of `.venv/bin/`.

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.lock
.venv/bin/pip install --no-deps .
cp .env.example .env    # set MEMVAULT_API_TOKEN and MEMVAULT_DATABASE_URL
.venv/bin/alembic upgrade head
.venv/bin/uvicorn memvault.main:app --port 8000
```

For the browser app, build the assets first with Node 22 LTS and npm. Start Uvicorn from the
repository root so FastAPI can find `frontend/dist`.

```bash
npm --prefix frontend ci
npm --prefix frontend run build
```

## Deploy on a VPS with HTTPS

1. Point a DNS A record (e.g. `memory.example.com`) at your server.
2. In `.env` set `MEMVAULT_DOMAIN=memory.example.com`, add it to
   `MEMVAULT_ALLOWED_HOSTS` (e.g. `localhost,localhost:*,memory.example.com`),
   and add `tls` to the profiles: `COMPOSE_PROFILES=db,tls`.
3. Run `docker compose up -d`. Caddy gets a Let's Encrypt certificate automatically.

The app port is bound to `127.0.0.1` only; the public entry point is Caddy on 443.
The server refuses to start without `MEMVAULT_API_TOKEN`. A 1-2 GB VPS (amd64 or arm64)
is plenty when embeddings come from an API or the hash provider.
For Nginx or an existing reverse proxy, see [proxy and deployment settings](docs/frontend.md#reverse-proxies).

## Upgrading

```bash
docker compose pull && docker compose up -d
```

Database migrations run automatically on start. Pin `MEMVAULT_VERSION` in `.env`
(e.g. `0.1.0`) to upgrade deliberately, and read the [changelog](CHANGELOG.md) first.
Keep the same Compose project name, PostgreSQL volume, API token and embedding settings
when upgrading. The browser assets ship inside the app image.
Without Docker, pull the new source, reinstall, build the browser assets and run `alembic upgrade head`.

## Backups

With the bundled database, all data lives in the `pgdata` volume. Take a nightly dump
(e.g. from cron) and copy it off the server:

```bash
docker compose exec -T db pg_dump -U memvault -Fc memvault > memvault-$(date +%F).dump
```

Restore into a fresh stack with:

```bash
docker compose exec -T db pg_restore -U memvault -d memvault --clean --if-exists < memvault-YYYY-MM-DD.dump
```

Use **Import & Export** to download an instance or project JSON backup from the browser.
With an external database, also use your provider's database backup tooling.
`/health` returns 503 when the database is unreachable, so the Docker healthcheck and any
uptime monitor will notice an outage.

### Moving memories between instances

`GET /api/export` and `POST /api/import` round-trip: post the export file as-is.
Supersession links are kept (ids are remapped), embeddings are recomputed with the
target's provider, and memories that already exist are skipped, so re-running is safe.

```bash
curl -H "Authorization: Bearer $OLD_TOKEN" https://old.example.com/api/export > memories.json
curl -X POST -H "Authorization: Bearer $NEW_TOKEN" -H "Content-Type: application/json" \
  --data @memories.json https://new.example.com/api/import
```

### Importing Claude Code's memory

If you've used Claude Code's built-in memory (`~/.claude/projects/*/memory/*.md`), bring it in with:

```bash
memvault-import-claude-code             # dry run: lists what would be imported, per project
memvault-import-claude-code --apply     # import into http://localhost:8000
```

Each project folder becomes a memvault project (`...-Desktop-myapp` becomes `myapp`; use
`--project NAME` to override). Memory types map to kinds: `project` becomes a fact, `user` and
`feedback` become preferences, `reference` becomes a note. Re-running skips anything already
imported, and an edited file replaces the memory it was imported from. Options: `--url`
(defaults to `MEMVAULT_URL`), `--token` (defaults to `MEMVAULT_API_TOKEN` or `.env`), `--source`.

#### Sync automatically

To keep memvault in step with Claude Code without running anything, add a `Stop` hook to
`~/.claude/settings.json`. It runs after every reply, uploads only when a memory file changed,
and takes the server URL and token from the memvault MCP server you already added to Claude Code:

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "memvault-import-claude-code --apply --from-claude-config --if-changed --quiet",
            "timeout": 60
          }
        ]
      }
    ]
  }
}
```

Use the full path to `memvault-import-claude-code` if it is not on `PATH` (for example
`.venv/Scripts/memvault-import-claude-code.exe` on Windows).

Clients without hooks, such as ChatGPT and Claude.ai, save through the MCP tools. The server
tells them to save durable information as it comes up without being asked, and `get_context`
ends with a reminder that says when a project has not been saved to recently.

## Connect your AI clients

Every request needs `Authorization: Bearer <MEMVAULT_API_TOKEN>`.

**Claude Code**
```bash
claude mcp add --transport http memvault https://memory.example.com/mcp \
  --header "Authorization: Bearer $MEMVAULT_API_TOKEN"
```

**Cursor** (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "memvault": {
      "url": "https://memory.example.com/mcp",
      "headers": { "Authorization": "Bearer YOUR_TOKEN" }
    }
  }
}
```

**Local stdio** (any client that launches MCP servers as a command, with direct DB access)
```json
{
  "mcpServers": {
    "memvault": {
      "command": "memvault-mcp",
      "env": { "MEMVAULT_DATABASE_URL": "postgresql+psycopg://memvault:PASSWORD@localhost:5432/memvault" }
    }
  }
}
```

### ChatGPT and other OAuth-only clients

ChatGPT can only connect to remote MCP servers through OAuth, so MemVault includes a small
OAuth server. In ChatGPT, turn on Developer mode, create a connector with the URL
`https://memory.example.com/mcp` and OAuth authentication, then approve it on the MemVault
sign-in page with your API token. ChatGPT gets a one-hour access token and never sees the API
token. Connected apps are listed, and can be disconnected, in the web app's Settings.

To keep ChatGPT Projects in sync, add instructions to each Project naming its MemVault project;
the web app's **AI Connections → ChatGPT** page generates them. Allowed redirect hosts are set
with `MEMVAULT_OAUTH_REDIRECT_HOSTS`, and `MEMVAULT_PUBLIC_URL` fixes the advertised address if
your proxy hides it. See `/docs/clients` on your instance for the full guide.

## MCP tools

| Tool | What it does |
|---|---|
| `list_projects()` | Every project with its memory count, most recent first |
| `get_context(project, query?, token_budget?)` | Compiled context: checkpoint, current, proposed, history |
| `save_memory(project, content, kind?, status?, tags?, supersedes?, source?)` | Store a memory; returns possible conflicts |
| `search_memory(project, query, limit?, include_superseded?)` | Hybrid search |
| `checkpoint(project, goal, done?, next_steps?, decisions?, open_questions?, files?)` | Record where work stands; replaces the previous checkpoint |
| `set_memory_status(memory_id, status, superseded_by?)` | Verify, demote or supersede a memory |

The server also sends usage instructions to the model (read context first, save decisions,
supersede when things change, checkpoint before ending).

### Slash commands (MCP prompts)

| Prompt | In Claude Code | What it does |
|---|---|---|
| `recall(project, topic?)` | `/mcp__memvault__recall pigee` | Loads the project's memory into the conversation and summarizes where work stands |
| `checkpoint(project)` | `/mcp__memvault__checkpoint pigee` | Has the model save a checkpoint and any new durable memories before you stop |

## REST API

| Method | Path | |
|---|---|---|
| `GET` | `/api/memories` | paginated listing, project, status, kind, tags, creation and update dates and sorting |
| `POST` | `/api/memories` | create (supports `supersedes`) |
| `GET` | `/api/memories/search?project=&q=` | hybrid search (`mode=hybrid\|vector\|keyword`) |
| `GET` | `/api/memories/{id}` | read |
| `PATCH` | `/api/memories/{id}/status` | change status |
| `DELETE` | `/api/memories/{id}` | delete permanently (prefer superseding to keep history) |
| `GET` | `/api/projects` | list projects |
| `GET` | `/api/project-summaries` | paginated counts, activity and latest checkpoint |
| `GET` | `/api/overview` | instance-wide counts and recent records |
| `GET` | `/api/system` | authenticated, sanitized instance configuration |
| `DELETE` | `/api/projects/{project}?confirm={project}` | delete all of a project's memories |
| `GET` | `/api/projects/{project}/context` | compiled context |
| `POST` | `/api/projects/{project}/checkpoint` | create checkpoint |
| | `/api/project-context`, `/api/project-checkpoints`, `/api/project` | same project operations with `?project=` instead of a path segment |
| `GET` | `/api/export?project=` | JSON export |
| `POST` | `/api/import?project=` | import a JSON export (ids remapped, duplicates skipped) |

## Evaluation

`eval/` contains a benchmark of stale-fact retrieval: does memory return the *current*
fact, or an outdated one? Starter results on 8 scenarios (hash embeddings):

| strategy | current fact ranked first | stale fact in top 3 |
|---|---|---|
| vector only | 25% | 100% |
| hybrid, ignoring status | 25% | 100% |
| status-aware (memvault) | 100% | 0% |

This shows the *retrieval* side works when supersession is recorded. It does not yet
show that models record supersession reliably; measuring that, and running public
long-term-memory benchmarks, is the next milestone. See [eval/README.md](eval/README.md).

## Development

```bash
pip install -c requirements.lock -e ".[dev]"

# throwaway Postgres + pgvector for tests
docker run -d --name memvault-test -p 5433:5432 \
  -e POSTGRES_USER=memvault -e POSTGRES_PASSWORD=memvault -e POSTGRES_DB=memvault_test \
  pgvector/pgvector:pg16

export MEMVAULT_TEST_DATABASE_URL=postgresql+psycopg://memvault:memvault@localhost:5433/memvault_test
ruff check . && pytest
```

Without `MEMVAULT_TEST_DATABASE_URL`, database tests are skipped.

See [docs/architecture.md](docs/architecture.md) and [docs/frontend.md](docs/frontend.md)
for architecture, browser development and verification.

## Roadmap

- [x] OAuth for remote MCP (hosted web clients such as ChatGPT)
- [ ] Automatic supersession: let a model judge conflicts on save
- [ ] Run LongMemEval / LoCoMo-style benchmarks; measure cross-model handoff success
- [ ] Per-project API keys and read-only tokens
- [x] Import from JSON export
- [ ] Encrypted backups
- [x] Browser workbench for managing and retrieving memories

## License

Apache 2.0. See [LICENSE](LICENSE).
