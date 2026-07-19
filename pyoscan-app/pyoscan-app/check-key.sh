#!/usr/bin/env bash
# Prüft, ob der OpenSea-Key greift und ob die Chain unterstützt wird.
set -u
[ -f .env.local ] && set -a && . ./.env.local && set +a
: "${OPENSEA_API_KEY:?OPENSEA_API_KEY not set}"
: "${COLLECTION_SLUG:=py0py0py0py0}"

echo "→ /collections/$COLLECTION_SLUG"
curl -s -o /tmp/c.json -w "  HTTP %{http_code}\n" \
  -H "x-api-key: $OPENSEA_API_KEY" -H "accept: application/json" \
  "https://api.opensea.io/api/v2/collections/$COLLECTION_SLUG"
head -c 300 /tmp/c.json; echo; echo

echo "→ /collections/$COLLECTION_SLUG/stats"
curl -s -o /tmp/s.json -w "  HTTP %{http_code}\n" \
  -H "x-api-key: $OPENSEA_API_KEY" -H "accept: application/json" \
  "https://api.opensea.io/api/v2/collections/$COLLECTION_SLUG/stats"
head -c 300 /tmp/s.json; echo; echo

echo "→ /events/collection/$COLLECTION_SLUG?event_type=sale"
curl -s -o /tmp/e.json -w "  HTTP %{http_code}\n" \
  -H "x-api-key: $OPENSEA_API_KEY" -H "accept: application/json" \
  "https://api.opensea.io/api/v2/events/collection/$COLLECTION_SLUG?event_type=sale&limit=3"
head -c 400 /tmp/e.json; echo
