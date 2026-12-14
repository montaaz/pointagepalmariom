#!/usr/bin/env bash
# Asks the running app to compute presence / retards / absences / payroll
# for every day of the current month up to today.  Usage: db/sync_demo.sh [http://localhost:3000]
set -euo pipefail
BASE="${1:-http://localhost:3000}"
MONTH="$(date +%Y_%m)"
gq() { curl -sf "$BASE/api/graphql" -H 'content-type: application/json' -H "x-machine-key: ${MACHINE_API_KEY:?set MACHINE_API_KEY (same value as in the application .env)}" --data "{\"query\":\"$1\"}"; echo; }
gq "mutation{initPayrollMonth(month:\\\"$MONTH\\\")}"
for d in $(seq 1 "$(date +%-d)"); do
  gq "mutation{syncAttendance(date:\\\"$(date +%Y-%m)-$(printf %02d "$d")\\\")}"
done
