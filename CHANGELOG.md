# Changelog

All notable changes are listed here. memvault follows [semantic versioning](https://semver.org);
until 1.0, minor versions may include breaking changes, which are called out below.

## [0.6.2] - 2026-12-21

### Added

- Automatic Claude Code sync. `memvault-import-claude-code` gains `--from-claude-config`, which
  takes the server URL and token from the memvault MCP server in `~/.claude.json`, `--if-changed`,
  which skips the upload when no memory file changed since the last successful sync, and
  `--quiet`. Together they can run from a Claude Code `Stop` hook; see the README.
- `MEMVAULT_URL` sets the importer's default server URL.

## [0.6.1] - 2026-12-21

### Changed

- MCP clients are told to keep memory in sync on their own: the server instructions and the
  `save_memory` and `checkpoint` tool descriptions now ask the model to save decisions, facts,
  preferences, completed work and failed approaches as they come up, without waiting to be
  asked, and to checkpoint after substantial work.
- `get_context` over MCP ends with a "Keep this memory current" reminder, which also says how
  long ago the project was last saved when that is more than three days. This reaches clients,
  such as ChatGPT, that may not read server instructions.

### Fixed

- Re-importing an edited Claude Code memory file no longer leaves two current memories. The new
  version now supersedes the memory imported from the same file (same project, source and
  `claude_code_name`). `POST /api/import` reports how many it replaced in `superseded`.

## [0.6.0] - 2026-12-16

### Added

- OAuth sign-in for hosted MCP clients that cannot send a bearer token, such as ChatGPT:
  protected-resource and authorization-server metadata, dynamic client registration, the
  authorization-code flow with PKCE and rotating refresh tokens. Approving an app requires the
  API token. OAuth tokens work on `/mcp` only. New settings: `MEMVAULT_OAUTH_ENABLED`,
  `MEMVAULT_PUBLIC_URL` and `MEMVAULT_OAUTH_REDIRECT_HOSTS`.
- `list_projects` MCP tool, so a model can find the right project name on its own.
- Connected apps in Settings, with disconnect, and `GET`/`DELETE /api/oauth/clients`.
- ChatGPT setup on the AI Connections page, including instructions for ChatGPT Projects.

### Changed

- `/mcp` 401 responses now include `WWW-Authenticate: Bearer resource_metadata=...` when OAuth
  is enabled, so clients can discover the authorization server.
- Database migration `0002` adds the `oauth_clients` and `oauth_grants` tables. It runs
  automatically on start.

## [0.5.0] - 2026-12-15

### Added

- Documentation site at `/docs`: guides, concepts, configuration, deployment, security, MCP tools
  and an API reference generated from the running server's OpenAPI document, with cURL, Python
  and JavaScript examples and documentation search. It is public and contains no instance data.

### Changed

- Redesigned web app: neutral off-white light theme, near-black dark theme and a single green
  accent; aligned overview metrics with a status composition bar, a two-column activity grid
  and a projects table; the instance address and version in the sidebar.
- Swagger UI moved from `/docs` to `/docs/swagger` when the web app is built. `/openapi.json`
  is unchanged, and `/docs` still serves Swagger UI when no browser build is present.
- The overview lists the eight most recently updated memories instead of six.

### Fixed

- "Open latest checkpoint" waits for the project summary to refresh instead of opening the
  previous checkpoint right after a new one is saved.
- Secondary text meets WCAG AA contrast in both themes.

## [0.4.0] - 2026-12-15

### Added

- Same-origin MemVault web app with a paginated memory explorer, conflict review, project
  operations, checkpoints, MCP setup, retrieval comparison, JSON transfer and system health.
- Instance-token sign-in, keyboard navigation, light and dark themes, and an optional sample
  workflow that resumes from the browser.
- Authenticated memory listing and filters, project summaries, overview data, and sanitized
  instance configuration.
- Multi-stage image build for the static frontend, frontend checks in CI, and a Compose
  smoke test that exercises the bundled app, PostgreSQL and MCP.
- `GET /api/memories/search` accepts the same status, kind, tag and date filters as the listing.
- Project routes accept names containing `/`, and query-parameter equivalents
  (`GET /api/project-context`, `POST /api/project-checkpoints`, `DELETE /api/project`) take
  the project as `?project=`.

### Changed

- `/` and the web app paths (`/memories`, `/projects`, ...) now serve the browser app.
  Unknown paths, including unknown `/api/*` routes, still return JSON 404s.
- The Docker image no longer writes Uvicorn request access logs, so tokens and retrieval
  queries in URLs stay out of logs. Use your reverse proxy for request logging.
- Database failures in REST requests return `503 {"detail": "Database operation failed"}`
  instead of an unhandled 500.

### Fixed

- English full-text queries apply stemming once, preserving ranked matches for normalized terms.
- Checkpoint writes for the same project are serialized across REST and MCP.

### Security

- Same-origin browser requests, a restrictive application Content Security Policy,
  no-store REST responses, and size limits on JSON writes.

## [0.3.0] - 2026-12-11

### Added
- `DELETE /api/memories/{id}` permanently deletes a memory. Memories it had superseded stay
  history; their ids are returned so one can be restored deliberately.
- `DELETE /api/projects/{project}?confirm={project}` deletes all of a project's memories.
  Deletion is REST-only: models are expected to supersede, not delete.

## [0.2.0] - 2026-12-10

### Added
- `memvault-import-claude-code`: import Claude Code's memory files
  (`~/.claude/projects/*/memory/*.md`) into memvault. Dry run by default; each project
  folder becomes a memvault project, and re-running skips memories already imported.
- MCP prompts `recall` and `checkpoint`, shown as slash commands in clients such as
  Claude Code (`/mcp__memvault__recall`, `/mcp__memvault__checkpoint`).

## [0.1.0] - 2026-12-10

First public release.

### Features
- Status-aware memory (proposed / verified / superseded) with supersession links
- Conflict hints when saving a memory that resembles a current one
- Hybrid search: Postgres full-text and pgvector, fused with reciprocal rank fusion
- Token-bounded context compiler and checkpoints for handing work between models
- MCP over Streamable HTTP and stdio, plus a REST API with interactive docs at `/docs`
- Embeddings from a built-in hash embedder, any OpenAI-compatible API, or Ollama
- JSON export and import (`GET /api/export`, `POST /api/import`); import keeps
  supersession links, recomputes embeddings and skips duplicates

### Self-hosting
- Docker image published to `ghcr.io/silvokyda/memvault` for amd64 and arm64
- Docker Compose with an optional bundled Postgres (`db` profile) or any external
  Postgres with pgvector, and automatic HTTPS with Caddy (`tls` profile)
- Pinned dependencies (`requirements.lock`) for reproducible installs
- Database migrations run automatically on start

### Security and reliability
- Bearer token required on every API and MCP request; the server refuses to start without one
- DNS-rebinding protection on the MCP endpoint
- Input size limits on all writes and queries
- `/health` checks the database and returns 503 when it is unreachable
- Embedding provider failures return 502 instead of an opaque error
