# Architecture

```
 AI clients (Claude Code, Cursor, local agents, scripts)
        |                    |
   MCP (HTTP / stdio)     REST /api
        |                    |
        +---------+----------+
                  |
          BearerAuth + Host check
                  |
             service.py   <- all memory logic lives here
          /       |        \
   embeddings   search    context compiler
   (hash/openai (FTS + vector,  (checkpoint, current,
    /ollama)     RRF fusion)     proposed, history)
                  |
        PostgreSQL + pgvector
```

## Modules

| File | Responsibility |
|---|---|
| `config.py` | Settings from `MEMVAULT_*` environment variables |
| `models.py` | `Memory` table: content, kind, status, supersession link, embedding, tsvector |
| `embeddings.py` | Embedding providers behind one `embed(texts)` interface |
| `service.py` | Save, supersede, search, checkpoint, compile context, export |
| `api.py` | REST routes (thin layer over `service`) |
| `mcp_server.py` | MCP tools (thin layer over `service`) and server instructions |
| `auth.py` | Bearer token check for both REST and MCP |
| `main.py` | Builds the ASGI app: `/api`, `/mcp`, `/health` |

## The memory model

One row per memory. Key fields:

- `project`: namespace; every query is scoped to one project
- `kind`: fact | decision | preference | task | checkpoint | note
- `status`: proposed | verified | superseded
- `superseded_by_id`: which memory replaced this one

Superseding is explicit: a new memory lists the ids it replaces. On save, memvault
returns similar current memories of the same kind as *possible conflicts*, and the
calling model decides whether to supersede them. Making this decision automatic and
measuring its accuracy is the main open research question.

## Retrieval

1. Candidates: top N by vector distance, and top N by full-text rank (terms ORed).
2. Fusion: reciprocal rank fusion, `score = sum 1 / (60 + rank)`.
3. Status weighting: superseded excluded by default; proposed multiplied by
   `MEMVAULT_PROPOSED_WEIGHT` (0.85).

## Context compilation

`get_context` builds a markdown block in priority order: latest checkpoint, current
memories, proposed memories, then up to 5 superseded memories explicitly labelled as
history. It stops at the token budget (estimated as characters / 4).

## Security model

- A token is required; the server refuses to start without one unless
  `MEMVAULT_ALLOW_NO_AUTH=true` (local development only).
- The MCP endpoint validates the `Host` header against `MEMVAULT_ALLOWED_HOSTS`
  (DNS-rebinding protection).
- docker compose binds the app to localhost; TLS terminates at Caddy.
- v0.1 has a single token with full access. Scoped tokens are on the roadmap.
