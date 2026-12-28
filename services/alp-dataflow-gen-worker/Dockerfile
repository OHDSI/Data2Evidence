# syntax=docker/dockerfile:1
# D2E dataflow process workers: a generic base (pixi + prefect) with a baked
# warm cache of the release's bundled flow plugins. Flow envs are pixi projects
# provisioned from plugin artifacts (see run-flow.sh / provision-envs.sh);
# installing or updating a flow plugin never requires rebuilding an image.
#
# Three images, one per Prefect work queue (trex sets a deployment's queue from
# its plugin's trex.flow.workQueue):
#   worker          queue default   base, data_management, search_embedding
#   worker-studies  queue studies   hades, cohort_discovery
#   worker-etl      queue etl       data_transformation, loyalty_score, eq5d5l
# `worker` is the last stage, so it is what a build without --target produces.
#
# Build topology: every image is a FROM lineage on worker-base, so each env
# exists exactly once as native layers (COPY --from a stage snapshot doubles the
# builder's disk use) and the images share worker-base's layers when they are
# built by the same builder. Each image holds at most one renv-compiled env, so
# no two heavy compiles share a lineage. The scripts that change most often sit
# above the envs, so editing them does not rebuild an env.
#
# Size: pixi-cache hardlinks dedupe only within a stage, and overlayfs copies a
# file up before linking it, so nothing can be shared across layers after the
# fact. The python-only groups of an image are therefore provisioned, stripped
# and deduped (slim-envs.sh --dedupe, over their own dirs only) in one RUN.
# Every provisioning RUN also strips its build-only content (slim-envs.sh
# --strip) and the renv/pip/npm download caches in the layer that created them,
# because a later RUN can only add whiteouts. The pixi cache lives on a cache
# mount for the same reason: it is a build input, and at runtime
# provision-envs.sh refills it on demand for artifact-delivered plugins.


FROM --platform=linux/amd64 ghcr.io/data2evidence/whiterabbit:master AS whiterabbit_base

FROM ubuntu:24.04 AS staging
RUN apt-get update && apt-get install -y --no-install-recommends python3 \
    && rm -rf /var/lib/apt/lists/*
COPY plugins/flows/build /src/plugins/flows/build
COPY plugins/flows/_shared_flow_utils /src/plugins/flows/_shared_flow_utils
COPY plugins/flows/__init__.py /src/plugins/flows/__init__.py
# stage_group <repo-group-dir> <npm-short-name>: same staged layout the npm
# tarball ships (stage_package.sh is the single source of truth), so baked and
# artifact-delivered plugins are byte-identical.
COPY <<'EOF' /usr/local/bin/stage_group
#!/bin/sh
set -eu
g="$1"; short="$2"
cd "/src/plugins/flows/$g"
bash ../build/stage_package.sh
dest="/staged/$short/baked"; mkdir -p "$dest"
cp -a flows _shared_flow_utils __init__.py pyproject.toml pixi.lock "$dest/"
for extra in renv.lock renv.aarch64.lock setup_assets.sh setup_r.sh rprofile_java.R; do
  [ -f "$extra" ] && cp "$extra" "$dest/" || true
done
EOF
RUN chmod +x /usr/local/bin/stage_group
COPY plugins/flows/loyalty_score /src/plugins/flows/loyalty_score
RUN stage_group loyalty_score loyalty-score-flow
COPY plugins/flows/eq5d5l_index_calculation /src/plugins/flows/eq5d5l_index_calculation
RUN stage_group eq5d5l_index_calculation eq5d5l-index-calculation-flow
COPY plugins/flows/data_management /src/plugins/flows/data_management
RUN stage_group data_management data-management-flow
COPY plugins/flows/search_embedding /src/plugins/flows/search_embedding
RUN stage_group search_embedding search-embedding-flow
COPY plugins/flows/base /src/plugins/flows/base
RUN stage_group base d2e-flows
COPY etl/flows/data_transformation /src/plugins/flows/data_transformation
RUN stage_group data_transformation data-transformation-flow

# Stage each plugin's manifests, lockfiles, and provisioning scripts.
FROM scratch AS dependency-staging
# cohort-discovery-flow
COPY \
    plugins/flows/cohort_discovery/pyproject.toml \
    plugins/flows/cohort_discovery/pixi.lock \
    plugins/flows/cohort_discovery/setup_assets.sh \
    /staged/cohort-discovery-flow/baked/
# loyalty-score-flow
COPY \
    plugins/flows/loyalty_score/pyproject.toml \
    plugins/flows/loyalty_score/pixi.lock \
    /staged/loyalty-score-flow/baked/
# eq5d5l-index-calculation-flow
COPY \
    plugins/flows/eq5d5l_index_calculation/pyproject.toml \
    plugins/flows/eq5d5l_index_calculation/pixi.lock \
    /staged/eq5d5l-index-calculation-flow/baked/
# data-management-flow
COPY \
    plugins/flows/data_management/pyproject.toml \
    plugins/flows/data_management/pixi.lock \
    /staged/data-management-flow/baked/
# search-embedding-flow
COPY \
    plugins/flows/search_embedding/pyproject.toml \
    plugins/flows/search_embedding/pixi.lock \
    /staged/search-embedding-flow/baked/
# hades-flow
COPY \
    plugins/flows/hades/pyproject.toml \
    plugins/flows/hades/pixi.lock \
    plugins/flows/hades/renv.lock \
    plugins/flows/hades/renv.aarch64.lock \
    plugins/flows/hades/setup_r.sh \
    plugins/flows/hades/rprofile_java.R \
    /staged/hades-flow/baked/
# data-transformation-flow
COPY \
    etl/flows/data_transformation/pyproject.toml \
    etl/flows/data_transformation/pixi.lock \
    etl/flows/data_transformation/renv.lock \
    etl/flows/data_transformation/renv.aarch64.lock \
    etl/flows/data_transformation/setup_assets.sh \
    etl/flows/data_transformation/setup_r.sh \
    /staged/data-transformation-flow/baked/
# d2e-flows
COPY \
    plugins/flows/base/pyproject.toml \
    plugins/flows/base/pixi.lock \
    plugins/flows/base/renv.lock \
    plugins/flows/base/renv.aarch64.lock \
    plugins/flows/base/setup_assets.sh \
    plugins/flows/base/setup_r.sh \
    /staged/d2e-flows/baked/

# Shared base for the env-build stages and the final images: same apt set and
# pixi binary everywhere, so envs compile in exactly the runtime they run in.
FROM ubuntu:24.04 AS worker-base
ARG PIXI_VERSION=0.72.2
ENV PIXI_CACHE_DIR=/opt/pixi/cache \
    D2E_FLOWS_CACHE=/var/lib/d2e-flows \
    PATH=/usr/local/bin:$PATH
# git: pixi/uv fetch direct git dependencies (data_transformation's ner env,
# cohort_discovery's bunny env) during provisioning, before any env exists that
# could provide it.
# unzip: entrypoint.sh runtime-unpacks the BigQuery JDBC driver zip (the
# Simba driver is proprietary and cannot be baked into the image — see
# entrypoint.sh for the download step).
# tini: runs as PID 1 and reaps orphaned processes. Without it PID 1 is
# `pixi run`, which never reaps, so every stopped or cancelled flow run left
# zombie processes behind (#3870).
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl git python3 tini unzip \
    && rm -rf /var/lib/apt/lists/*
# pixi ships one static musl binary per architecture, so the asset name has to
# follow the leg being built (TARGETARCH is amd64 | arm64 under buildx). A
# hardcoded x86_64 asset installs fine on arm64 and then fails at the first
# `pixi` invocation with "exec format error".
ARG TARGETARCH
RUN set -eu; \
    case "${TARGETARCH:-amd64}" in \
      amd64) PIXI_TARGET=x86_64-unknown-linux-musl ;; \
      arm64) PIXI_TARGET=aarch64-unknown-linux-musl ;; \
      *) echo "unsupported TARGETARCH=${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    curl -fsSL "https://github.com/prefix-dev/pixi/releases/download/v${PIXI_VERSION}/pixi-${PIXI_TARGET}" \
        -o /usr/local/bin/pixi && chmod +x /usr/local/bin/pixi
COPY services/alp-dataflow-gen-worker/provision-envs.sh /app/provision-envs.sh
COPY services/alp-dataflow-gen-worker/slim-envs.sh /app/slim-envs.sh
# Every launcher (run-flow.sh, sibyl/run-flow.sh) starts the flow through this,
# so cancelling a run stops all of its processes (#3870).
COPY services/alp-dataflow-gen-worker/run-in-group.sh /app/run-in-group.sh
RUN chmod 755 /app/provision-envs.sh /app/slim-envs.sh /app/run-in-group.sh
# The worker's own Prefect environment (also pixi-managed, lockfile-pinned).
COPY services/alp-dataflow-gen-worker/pyproject.toml services/alp-dataflow-gen-worker/pixi.lock /opt/worker/
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    pixi install --locked --manifest-path /opt/worker/pyproject.toml \
 && /app/slim-envs.sh --strip /opt/worker
WORKDIR /app
ENTRYPOINT ["/usr/bin/tini", "--", "/entrypoint.sh"]

# Build once per builder. Keep the project metadata outside the plugin tree.
FROM --platform=$BUILDPLATFORM python:3.12-slim AS flow-client-wheel
WORKDIR /build
COPY services/alp-dataflow-gen-worker/flow-client/pyproject.toml .
COPY plugins/flows/_shared_flow_utils/ _shared_flow_utils/
RUN python -m pip wheel --no-deps --wheel-dir /wheels .
COPY services/alp-dataflow-gen-worker/flow-client/verify.py /verify.py
RUN --network=none python -m pip install --no-index --no-deps /wheels/*.whl \
 && cd / && python -I /verify.py

# Public base for external process workers. The flow interpreter is separate
# from /opt/worker, so distribute the wheel without installing into Prefect.
FROM worker-base AS published-worker-base
COPY --from=flow-client-wheel /wheels/ /opt/d2e/wheels/
COPY --chmod=755 services/alp-dataflow-gen-worker/entrypoint.sh /entrypoint.sh
COPY --chmod=755 services/alp-dataflow-gen-worker/run-flow.sh /app/run-flow.sh
COPY plugins/flows/drivers/ /app/inst/drivers/

# ---------------------------------------------------------------- worker-studies
FROM worker-base AS studies-runtime
COPY --from=dependency-staging /staged/hades-flow /var/lib/d2e-flows/hades-flow
# Secret mount, not a build-arg: the token differs per CI run and an ARG would
# poison this stage's cache key (registry cache would never hit).
RUN --mount=type=secret,id=github_pat \
    --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    MAKEFLAGS="-j$(nproc)" GITHUB_PAT="$(cat /run/secrets/github_pat 2>/dev/null || true)" \
    /app/provision-envs.sh --dir /var/lib/d2e-flows/hades-flow/baked \
 && /app/slim-envs.sh --strip /var/lib/d2e-flows/hades-flow/baked \
 && rm -rf /root/.cache /root/.npm
COPY --from=dependency-staging /staged/cohort-discovery-flow /var/lib/d2e-flows/cohort-discovery-flow
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    /app/provision-envs.sh --dir /var/lib/d2e-flows/cohort-discovery-flow/baked \
 && /app/slim-envs.sh --strip /var/lib/d2e-flows/cohort-discovery-flow/baked \
 && /app/slim-envs.sh --dedupe /var/lib/d2e-flows/cohort-discovery-flow \
 && rm -rf /root/.cache /root/.npm
COPY services/alp-dataflow-gen-worker/run-flow.sh /app/
COPY services/alp-dataflow-gen-worker/entrypoint.sh /entrypoint.sh
COPY plugins/flows/drivers /app/inst/drivers/
RUN chmod 755 /app/run-flow.sh /entrypoint.sh

# Independent of the caller's checkout and of the target CPU architecture.
FROM --platform=$BUILDPLATFORM python:3.12-slim AS sibyl-release
COPY services/alp-dataflow-gen-worker/sibyl/pins.json services/alp-dataflow-gen-worker/sibyl/artifacts.py services/alp-dataflow-gen-worker/sibyl/deployment.py /release/
RUN python3 /release/artifacts.py

# Both image names now use the same release for every studies deployment.
FROM studies-runtime AS worker-studies-sibyl
COPY --from=sibyl-release /release /app/sibyl
COPY --chmod=755 services/alp-dataflow-gen-worker/sibyl/run-studies.sh /app/sibyl/
# The R connector requires an explicit default for direct cohort generation.
# Strategus selects its own dialect when it creates its execution settings.
ENV trex_connection=false
COPY --chmod=755 services/alp-dataflow-gen-worker/run-flow.sh /app/run-flow-legacy.sh
COPY --chmod=755 services/alp-dataflow-gen-worker/sibyl/run-flow.sh /app/run-flow.sh
RUN --network=none python3 /app/sibyl/deployment.py --smoke && touch /app/sibyl/canonical

FROM worker-studies-sibyl AS worker-studies

# -------------------------------------------------------------------- worker-etl
FROM worker-base AS worker-etl
# xvfb: required by white_rabbit_plugin (Java AWT headless display) and not
# available on conda-forge.
RUN apt-get update && apt-get install -y --no-install-recommends xvfb \
    && rm -rf /var/lib/apt/lists/*
COPY --from=dependency-staging /staged/data-transformation-flow /var/lib/d2e-flows/data-transformation-flow
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    MAKEFLAGS="-j$(nproc)" /app/provision-envs.sh --dir /var/lib/d2e-flows/data-transformation-flow/baked \
 && /app/slim-envs.sh --strip /var/lib/d2e-flows/data-transformation-flow/baked \
 && rm -rf /root/.cache /root/.npm
COPY --from=dependency-staging /staged/loyalty-score-flow /var/lib/d2e-flows/loyalty-score-flow
COPY --from=dependency-staging /staged/eq5d5l-index-calculation-flow /var/lib/d2e-flows/eq5d5l-index-calculation-flow
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    set -e; \
    for group in loyalty-score-flow eq5d5l-index-calculation-flow; do \
      /app/provision-envs.sh --dir "/var/lib/d2e-flows/$group/baked"; \
    done; \
    /app/slim-envs.sh --strip /var/lib/d2e-flows/loyalty-score-flow/baked /var/lib/d2e-flows/eq5d5l-index-calculation-flow/baked; \
    /app/slim-envs.sh --dedupe /var/lib/d2e-flows/loyalty-score-flow /var/lib/d2e-flows/eq5d5l-index-calculation-flow; \
    rm -rf /root/.cache /root/.npm
COPY services/alp-dataflow-gen-worker/run-flow.sh /app/
COPY services/alp-dataflow-gen-worker/entrypoint.sh /entrypoint.sh
COPY plugins/flows/drivers /app/inst/drivers/
RUN chmod 755 /app/run-flow.sh /entrypoint.sh
COPY --from=staging /staged/data-transformation-flow /var/lib/d2e-flows/data-transformation-flow
COPY --from=staging /staged/loyalty-score-flow /var/lib/d2e-flows/loyalty-score-flow
COPY --from=staging /staged/eq5d5l-index-calculation-flow /var/lib/d2e-flows/eq5d5l-index-calculation-flow
COPY --from=whiterabbit_base /dist ${D2E_FLOWS_CACHE}/data-transformation-flow/baked/flows/white_rabbit_plugin/dist

# ------------------------------------------------------------------------ worker
# Everything `d2e setupdemo` runs (cache, DQD, DC, version info, phenotype) and
# dataset creation, so this one image is enough for a working installation.
FROM worker-base AS worker
COPY --from=dependency-staging /staged/d2e-flows /var/lib/d2e-flows/d2e-flows
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    MAKEFLAGS="-j$(nproc)" /app/provision-envs.sh --dir /var/lib/d2e-flows/d2e-flows/baked \
 && /app/slim-envs.sh --strip /var/lib/d2e-flows/d2e-flows/baked \
 && rm -rf /root/.cache /root/.npm
COPY --from=dependency-staging /staged/data-management-flow /var/lib/d2e-flows/data-management-flow
COPY --from=dependency-staging /staged/search-embedding-flow /var/lib/d2e-flows/search-embedding-flow
RUN --mount=type=cache,target=/opt/pixi/cache,sharing=locked \
    set -e; \
    for group in data-management-flow search-embedding-flow; do \
      /app/provision-envs.sh --dir "/var/lib/d2e-flows/$group/baked"; \
    done; \
    /app/slim-envs.sh --strip /var/lib/d2e-flows/data-management-flow/baked /var/lib/d2e-flows/search-embedding-flow/baked; \
    /app/slim-envs.sh --dedupe /var/lib/d2e-flows/data-management-flow /var/lib/d2e-flows/search-embedding-flow; \
    rm -rf /root/.cache /root/.npm
COPY services/alp-dataflow-gen-worker/run-flow.sh /app/
COPY services/alp-dataflow-gen-worker/entrypoint.sh /entrypoint.sh
COPY plugins/flows/drivers /app/inst/drivers/
RUN chmod 755 /app/run-flow.sh /entrypoint.sh
COPY --from=staging /staged/d2e-flows /var/lib/d2e-flows/d2e-flows
COPY --from=staging /staged/data-management-flow /var/lib/d2e-flows/data-management-flow
COPY --from=staging /staged/search-embedding-flow /var/lib/d2e-flows/search-embedding-flow
