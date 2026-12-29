#!/usr/bin/env bash
# Render only. No image pulls, cluster or environment file required.
set -euo pipefail
cd "$(dirname "$0")/../../.."
chart=charts/d2e-services
default=ghcr.io/ohdsi/sibyl-d2e-studies-worker:0.1.0-beta.3
rollback=registry.example.org/d2e-dataflow-gen-worker-studies@sha256:$(printf '%064d' 1)
export TREX__SQL__PASSWORD=test TREX__SQL_TOKEN=test TREX_ROOT_KEY=test
export SUPABASE_STORAGE_JWT_SECRET=test TREX__OIDC__WEBAPI_CLIENT_SECRET=test
export DOCKER_TAG_NAME=test-d2e
for override in "" "$rollback"; do
  expected=${override:-$default}
  export SIBYL_STUDIES_WORKER_IMAGE="$override"
  DOCKER_IMAGE_PREFIX=ghcr.io/ohdsi/ docker --log-level error compose --env-file /dev/null -f docker-compose.yml \
    --profile studies --profile etl config --no-env-resolution --format json |
    jq -e --arg expected "$expected" '
      .services["alp-dataflow-gen-worker-studies"].image == $expected and
      .services["alp-dataflow-gen-worker"].image == "ghcr.io/ohdsi/d2e-dataflow-gen-worker:test-d2e" and
      .services["alp-dataflow-gen-worker-etl"].image == "ghcr.io/ohdsi/d2e-dataflow-gen-worker-etl:test-d2e"'
  rendered=$(helm template demo "$chart" -f "$chart/ci/test-values.yaml" \
    --set dataflowWorker.studies.enabled=true,dataflowWorker.etl.enabled=true \
    --set-string global.image.tag=test-d2e --set-string "sibylStudiesWorkerImage=$override" \
    --show-only templates/dataflow-worker-deployment.yaml)
  # The TLS initializer and process worker must resolve to the same image.
  for image in "$expected" ghcr.io/ohdsi/d2e-dataflow-gen-worker{,-etl}:test-d2e; do
    if [[ $(grep -Fc "image: \"$image\"" <<< "$rendered") != 2 ]]; then
      echo "Unexpected Helm image selection for $image" >&2
      exit 1
    fi
  done
done
