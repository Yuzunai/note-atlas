#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

usage() {
    echo "用法: $0 {to-sqlite|to-mariadb} [--dry-run|--replace]" >&2
    exit 2
}
case "${1:-}" in to-sqlite|to-mariadb) ;; *) usage ;; esac
case "${2:-}" in ''|--dry-run|--replace) ;; *) usage ;; esac
[ "$#" -le 2 ] || usage

# Use only this process's environment. Never edit the deployment's .env.
if [ "$1" = to-mariadb ] && [ "${2:-}" = --dry-run ]; then
    export DATABASE_DRIVER=sqlite
    docker compose build fieldmap
    exec docker compose run --rm --no-deps -T fieldmap migrate "$@"
fi

export DATABASE_DRIVER=mariadb
running=$(docker compose ps --status running --services)
if [ "${2:-}" != --dry-run ] && echo "$running" | grep -Eq "^(fieldmap|admin-api)$"; then
    echo "请先运行 docker compose stop admin admin-api fieldmap 停止写入。" >&2
    exit 1
fi
docker compose build fieldmap
if ! echo "$running" | grep -qx mariadb; then
    trap 'docker compose stop mariadb' EXIT
    docker compose up -d --wait mariadb
fi
docker compose run --rm --no-deps -T -v "$PWD/data:/app/data" \
    -e DATABASE_PATH=/app/data/fieldmap.sqlite fieldmap migrate "$@"
