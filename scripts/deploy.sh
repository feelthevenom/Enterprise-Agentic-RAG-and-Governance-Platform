#!/usr/bin/env bash
# Pull a versioned image from Azure Container Registry and replace the running
# application container on the Azure VM. Rolls back to the previous image if
# the new container fails its health check.
set -euo pipefail

IMAGE="${1:?Usage: deploy.sh <image> <acr-name>}"
ACR_NAME="${2:?Usage: deploy.sh <image> <acr-name>}"
CONTAINER_NAME="${CONTAINER_NAME:-enterprise-rag}"
ENV_FILE="${ENV_FILE:-/opt/enterprise-rag/.env}"
HOST_PORT="${HOST_PORT:-80}"
HEALTH_URL="http://127.0.0.1:${HOST_PORT}/health"
HEALTH_RETRIES="${HEALTH_RETRIES:-30}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Missing environment file: $ENV_FILE" >&2
  exit 1
fi
ENV_FILE="$(readlink -f "$ENV_FILE")"

PREVIOUS_IMAGE="$(docker inspect --format '{{.Config.Image}}' "$CONTAINER_NAME" 2>/dev/null || true)"

echo "Logging in to Azure Container Registry: ${ACR_NAME}"
az acr login --name "$ACR_NAME" >/dev/null

echo "Pulling image: ${IMAGE}"
docker pull "$IMAGE" >/dev/null

echo "Stopping existing container (if any)"
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

start_container() {
  local image="$1"
  # Mount the .env file so python-dotenv/pydantic-settings parse it exactly as
  # in local development (Docker's --env-file rejects spaces around '=' and
  # does not unquote values).
  docker run -d \
    --name "$CONTAINER_NAME" \
    --restart unless-stopped \
    -v "${ENV_FILE}:/app/.env:ro" \
    -p "${HOST_PORT}:8000" \
    --log-opt max-size=10m \
    --log-opt max-file=3 \
    "$image" >/dev/null
}

wait_for_health() {
  local attempt
  for ((attempt = 1; attempt <= HEALTH_RETRIES; attempt++)); do
    if curl -fsS --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
      return 0
    fi
    if [[ "$(docker inspect --format '{{.State.Running}}' "$CONTAINER_NAME" 2>/dev/null || echo false)" != "true" ]]; then
      return 1
    fi
    sleep 2
  done
  return 1
}

echo "Starting new container: ${IMAGE}"
start_container "$IMAGE"

if wait_for_health; then
  echo "Deployment healthy at ${HEALTH_URL} (image: ${IMAGE})"
  docker image prune -f >/dev/null 2>&1 || true
  exit 0
fi

echo "ERROR: New container failed health check. Recent logs:" >&2
docker logs --tail 100 "$CONTAINER_NAME" >&2 || true
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

if [[ -n "$PREVIOUS_IMAGE" && "$PREVIOUS_IMAGE" != "$IMAGE" ]]; then
  echo "Rolling back to previous image: ${PREVIOUS_IMAGE}" >&2
  start_container "$PREVIOUS_IMAGE"
  if wait_for_health; then
    echo "Rollback succeeded; previous version is serving traffic." >&2
  else
    echo "ERROR: Rollback container also failed health check." >&2
    docker logs --tail 100 "$CONTAINER_NAME" >&2 || true
  fi
fi

exit 1
