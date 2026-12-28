# D2E worker base

Build from the repository root with
`docker build -f services/alp-dataflow-gen-worker/Dockerfile --target published-worker-base .`.
The worker-base workflow tests native linux/amd64 and linux/arm64 builds.
Relevant pushes to develop publish `ghcr.io/ohdsi/d2e-worker-base:<commit>`.
Use the multi-platform digest from the publish job summary in downstream builds.
PRs and manual checks build without pushing.

The image inherits the Pixi process worker in /opt/worker, /entrypoint.sh,
the generic /app/run-flow.sh launcher and provisioning scripts. Supply a
worker command, Prefect URL and queue when deploying. No flow is registered
or scientific environment installed by this target.

The single wheel in /opt/d2e/wheels preserves the _shared_flow_utils
namespace and SQL resources from plugins/flows. It is an internal payload
versioned with the image digest. It deliberately omits dependency resolution.
Use the consuming flow's locked Python 3.12 environment, including its
database drivers, R bindings and Prefect dependencies. For example, with
pip in that environment, run
`python -m pip install --no-index --no-deps /opt/d2e/wheels/*.whl`.
Do not ship a second _shared_flow_utils tree in the flow archive as that
would shadow the installed modules. Test imports with the actual consumer
lock before upgrading the base digest.
