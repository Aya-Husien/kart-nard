# CI/CD | current pipeline

[Pipeline diagram](pipeline.svg) · [Testing flow](testing-flow.svg)

The earlier supplied `last_version_without_cancelorders_telegram.zip` contains GitHub Actions workflow files. The new `last_version.zip` omits `.github/`, so the table and pipeline diagram describe the previously supplied workflow snapshot, not verified changes to the latest workflows. The latest `scripts/deploy.sh` is present and was reviewed. This dossier does not create GitLab CI code.

| Workflow file | Trigger / role | Actual steps |
|---|---|---|
| `.github/workflows/backend-ci.yml` | PR to main / reusable | Node 22, npm cache, npm install, lint:check, build, test:cov |
| `.github/workflows/integration-ci.yml` | PR to main / reusable | PostgreSQL 16 health check; full migration and test:e2e; separate orders-only job |
| `.github/workflows/database-migrations.yml` | PR to main / reusable | Validate comparison SHA, reject deletion/modification of tracked existing migrations, lint new standalone SQL via Squawk if present |
| `.github/workflows/dependencies-ci.yml` | PR to main / reusable | npm audit --audit-level=high |
| `.github/workflows/repository-hygiene.yml` | PR to main / reusable | Reject tracked local environment files except example/template/sample |
| `.github/workflows/deploy.yml` | Push to main / manual | Serialized deploy-production concurrency group, SSH via configured secret names, server forced command |

## Deployment sequence

The tracked `project/scripts/deploy.sh` assumes the server bootstrap has synced the checkout to origin/main and linked the root `.env` into `project/`. It prepares temporary swap if needed, limits Node heap, uses lower priority for `npm ci --no-audit --no-fund`, builds, runs migrations, and reloads `kart-nard` using PM2, then waits for `GET /api/v1/games` to answer 200. When PM2 still runs a build from another folder, it starts the new build from `project/` and returns to the previous build if the new one does not answer. The trap cleans up temporary swap. Nest shutdown hooks close workers/connections gracefully. Health endpoint checks database authentication. The untracked server bootstrap, PM2 configuration, reverse proxy and TLS configuration are not in the supplied archive.

## Operational verification gaps

- No evidence of mandatory GitHub branch protection or a dependency from the push-triggered deploy to CI completion; the diagram's dashed merge arrows are the expected process, not an enforced gate.
- Previously supplied integration workflow explicitly provisions PostgreSQL 16 but not a Redis service. OTP/reminder/assistant/queue startup and test requirements must be verified in CI; do not claim a green pipeline without a run log.
- No automatic rollback or post-deploy health check is shown in the tracked deploy script. A failed migration stops the script, but production rollback is not verified.
- Neither `.github/workflows/` nor `.gitlab-ci.yml` is included in the latest archive. No current pipeline-run evidence was supplied. If the evaluator requires only documentation of existing CI/CD, this folder covers it. For executable pipeline source, copy the existing original `.github/workflows/` and `scripts/deploy.sh` into `project/` yourself; no pipeline source has been modified or reproduced in this documentation-only package.

No secrets or private server credentials are included.
