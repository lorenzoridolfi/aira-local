#!/bin/sh
set -e
exec uvicorn personas_sinteticas_quali.main:app --host 0.0.0.0 --port 5802 --proxy-headers --forwarded-allow-ips='*'
