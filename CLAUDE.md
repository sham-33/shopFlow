# ShopFlow

Event-driven e-commerce backend: three NestJS services (order, inventory, payment) that talk only through Kafka. The design and the week-by-week build plan are in `docs/plan.md`; tick items there as they are finished.

A 4th service, an AI support agent (`apps/support-agent-service`), is being built from `docs/support-agent-plan.md`. The table at its top lists what changed from the original design and wins over the text below it.

An MCP server (`apps/mcp-service`, port 3005) lets AI apps such as Claude Code use ShopFlow through its REST APIs. See `docs/mcp-server.md`.

Follow the conventions below for every change. They are written for both people and AI agents.

@docs/engineering-conventions.md

## Commands

```bash
npm run infra:up                   # Postgres, Kafka, topics, AKHQ (Docker)
npm run migration:run:inventory    # apply migrations
npm run start:dev                  # inventory-service; add `-- order-service` for others
npm run typecheck && npm run lint && npm test
npm run test:int && npm run test:e2e   # Testcontainers: Docker must run
npm run stack:up                   # the built images in Docker Compose
npm run mcp:token -- --admin       # a token for the MCP server, and the command that adds it to Claude Code
npm run cluster:up                 # kind cluster + Argo CD; always pass --context kind-shopflow to kubectl
```

## Working agreements

- Edit `docs/plan.md` and `docs/support-agent-plan.md` with a script (for example `sed` or Python), not the editor tools. The editor's format-on-save reflows every table in them.
- Do not commit or push unless asked.
