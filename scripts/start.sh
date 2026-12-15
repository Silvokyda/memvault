#!/bin/sh
set -e

echo "Running database migrations..."
alembic upgrade head

echo "Starting memvault on :8000"
exec uvicorn memvault.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips="*" --no-access-log
