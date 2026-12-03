# GenovaAI V3 staging UAT — 4 December 2026 (WIB)

Environment: Ubuntu home-server-genfity, Docker Compose project genova-v3-staging, PostgreSQL 16 with isolated database and non-owner runtime and worker roles, public HTTPS at https://genova.genfity.my.id/workspace. No production database or main branch changes.

## Verified results

| Suite | Result | Evidence |
| --- | --- | --- |
| Final Linux automated regression (disposable DB, mock provider) | 23/23 pass | ~/genova-v3-staging/uat-regression.log |
| Real staging HTTP API and database, three roles/accounts | 38/38 pass | ~/genova-v3-staging/uat-local.log |
| Chromium web and MV3 extension via public HTTPS | 14/14 pass | .genova-v3/staging-browser.log and test-results/staging-public/ |
| Real HTTPS document worker, six formats including scanned PDF | 18/18 pass | .genova-v3/staging-formats.log |
| Prior local mock browser/extension workflow | 9/9 pass | test-results/v3-browser/ |
| Backend and extension build | pass | ~/genova-v3-staging/build.log and local extension release/ |
| Cloudflare route and public health | pass, HTTPS 200 | Cloudflare route added successfully and curl health |
| Docker resource limits | verified 3 CPU / 5120 MiB | docker inspect |

The checks overlap and are not a count of unique independent requirements. Mock results establish application behavior, not real AI answer accuracy. OCR was tested against synthetic English and Indonesian source text in scanned PDFs. A test-runner thread-limit failure when adding a second process inside a running constrained worker was resolved by using an isolated resource-capped regression container and actual upload UAT. No worker OOM or unexpected restart was observed during the document format tests.

## Open release gates

- Real Sumopod API key could not be submitted through the assistant's tool safety checks. User must enter a fresh key in AI Provider and run model discovery/inference tests. No actual model was configured or live model accuracy claimed.
- Real screenshot-to-answer workflow on a text-only model and vision accuracy require the live BYOK test. Local OCR and PDF scan pipeline are verified.
- Public self-registration and password-reset delivery need a configured email provider; staging uses pre-provisioned verified accounts.
- Four high advisories remain in the Prisma CLI dependency chain. No forced breaking major upgrade was applied. Do not treat staging as security-certified.
- Skills use deterministic sections and metadata + full-text retrieval, not a completed semantic/hybrid benchmark. Representative answer-quality evaluation remains.
- Legacy routes are disabled by V3, but historical tables and source remain for migration safety; no production data was migrated.
- CI/CD removed from V3 branch only; manual staging deployment. Production promotion requires separate review.

## Rollback

Stop only the staging project using docker compose -f docker-compose.v3.yml down (no -v). Remove only the genova.genfity.my.id Cloudflare route if needed. Preserve the staging DB volume and private credentials. Do not modify other projects or routes.
