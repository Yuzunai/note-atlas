# NoteAtlas · 笔记地图

[简体中文](README.zh-CN.md)

NoteAtlas is a map notes application built with AMap, a Vite frontend and a Go API. It includes a separate administration interface and supports SQLite and MariaDB.

## Features

- Create and edit point, area and building annotations on the map.
- Sign in to synchronize personal annotations across devices.
- Browse public broadcasts as a guest.
- Manage accounts, invitation codes, permissions and broadcasts in the admin interface.

## Quick start with Docker

Requirements are Docker and Docker Compose with `include` support.

```bash
cp .env.example .env
# Edit .env before starting
docker compose up -d --build
```

Set `AMAP_KEY` and `AMAP_SECURITY_CODE` to your AMap Web JS API credentials. The example selects SQLite. To use MariaDB, set `DATABASE_DRIVER=mariadb` and replace both database passwords with strong, distinct values.

Open the main application at http://localhost:8000 and the admin interface at http://localhost:8001. Check service status with `docker compose ps` and API health at http://localhost:8000/healthz.

Set `ADMIN_PASSWORD` in `.env` for the top-level `admin` account. When left empty, the server generates a password and persists it in the identity volume. Retrieve it from the identity service logs on first creation. Regular registration requires an invitation code.

Compose starts a private Redis cache for public broadcasts and refresh-token digests. Both services fall back to their databases when Redis is unavailable. See the [backend configuration](backend/README.md#redis).

## Identity and single sign-on

The identity service owns accounts and issues RS256 tokens. Both applications share a session on the same hostname. For existing installations, follow the [identity migration guide](identity/README.md) before starting the upgraded services.

## Storage

| Mode | Host storage |
| --- | --- |
| SQLite | `./data/note-atlas.sqlite` |
| MariaDB | `./data/${DB_NAME:-note_atlas}` |
| Docker development | `./data/note_atlas_dev` |

For existing deployments, see [upgrading from the old names](backend/README.md#从旧名称升级) before rebuilding.

Keep database files, passwords and backups out of Git. Back up data and stop writes before switching databases. Changing the driver does not synchronize existing data. See [database migration](backend/README.md#双向迁移与切库) for the migration script and overwrite options. Older named database volumes must be migrated before using the new bind mounts.

## Development

For hot reload with Docker, configure `.env` including MariaDB passwords, then run

```bash
docker compose -f compose.dev.yml up -d
docker compose -f compose.dev.yml logs -f api web admin
```

The main app runs at http://localhost:3000, admin at http://localhost:5174 and API at http://localhost:3001. Stop with `docker compose -f compose.dev.yml down`. See [DEV.md](DEV.md) for details.

For native development, install Node.js 22 and Go 1.27, prepare `.env`, then run in separate terminals

```bash
npm ci
npm --prefix admin ci
npm run api
```

```bash
npm run dev
```

```bash
npm run admin:dev
```

Start identity with `go -C identity run .` before running native APIs. The Vite servers use ports 5173 and 5174. The main API listens on 3001. Start the admin API separately with `npm run admin:api` on port 8082.

## Build

```bash
npm run build
npm run admin:build
go -C backend build -o /tmp/note-atlas .
go -C admin-backend build -o /tmp/note-atlas-admin .
```

## Project layout

- `src.js`, `app/`, `style.css` — map entry point, feature modules, templates and styles
- `admin/src.js`, `admin/app/` — admin entry point, user management and invitations
- `tests/` — frontend tests using Node.js
- `backend/` and `admin-backend/` — independent Go service entry points
- `server/` — shared database, authentication and API implementation
- `identity/` — identity service and account migration
- `compose.*.yml` — deployment and development services
- `scripts/` — development and database migration scripts

See the [backend guide](backend/README.md) for API endpoints and configuration.


## Open-source dependencies and acknowledgments

This project uses the following open-source software. Thanks to their maintainers and contributors. Each dependency is subject to its own license.

- [Vite](https://github.com/vitejs/vite) for frontend development and builds.
- [Go](https://go.dev/) for backend services.
- [go-sql-driver/mysql](https://github.com/go-sql-driver/mysql) and [modernc.org/sqlite](https://pkg.go.dev/modernc.org/sqlite) for database access.
- [Go Crypto](https://pkg.go.dev/golang.org/x/crypto) for cryptographic functionality.
- [SQLite](https://sqlite.org/) and [MariaDB](https://mariadb.org/) for data storage.

Map features use [AMap](https://lbs.amap.com/), subject to its service terms. See the npm lockfiles and each Go module's go.mod and go.sum for dependencies and versions.

## AI generation disclosure

This project uses AI to assist in generating code and documentation. Review the code, security configuration and dependency licenses before deployment.
