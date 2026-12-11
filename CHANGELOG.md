# Changelog

All notable changes are listed here. memvault follows [semantic versioning](https://semver.org);
until 1.0, minor versions may include breaking changes, which are called out below.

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
