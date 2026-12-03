# GenovaAI V3

A BYOK study workspace for authorized practice and review. Each user selects one OpenAI-compatible provider and model; no shared application API key, credit pool, model rotation, or paid balance is used by the V3 runtime.

## Architecture

- Next.js workspace and V3 HTTP API; PostgreSQL 16 and tenant-scoped RLS.
- Separate durable document and agent workers; explicit session IDs, source-linked Markdown skills, evidence validation, bounded job retries.
- PDF, scanned PDF (offline Indonesian/English OCR), PPTX, DOCX, TXT, and Markdown. Text-only models receive OCR text for image review; visual diagrams require manual review or a tested vision model.
- Browser extension lives in the separate genovaai-extension repository; visible study review side panel, explicit submission and permission confirmation.

## Staging (manual)

Public URL: https://genova.genfity.my.id/workspace
Home server path: ~/genova-v3-staging
Docker project: genova-v3-staging

Build from an audited source snapshot without local environment files:
```sh
docker build --target worker -f Dockerfile.v3 -t genova-v3:staging .
bash scripts/staging-bootstrap.sh
```

Bootstrap is scoped to a directory named genova-v3-staging; creates local random environment credentials, runs migrations as a dedicated owner, grants restricted runtime and worker roles, seeds three staging accounts and starts the application. Do not run this against a production database. Existing staging account passwords are not overwritten. Read passwords privately from private/accounts.json on the home server (mode 0600).

The four running services are capped at 3 CPU / 5120 MiB combined. Web binds 127.0.0.1:18090; the existing home-server-genfity Cloudflare Tunnel routes the new hostname to http://genova-v3-web:8090 on the genfity-edge network. Database has no published host port. No automated CI/CD is enabled on this branch. Production and old database are not migrated.

## Verification

```sh
npm run typecheck
npm run test:v3
```

For disposable Linux integration tests on staging:
```sh
bash scripts/staging-regression.sh
python3 scripts/staging-uat.py http://127.0.0.1:18090
```

The regression runner temporarily replaces the agent worker with a resource-capped test container, creates a uniquely named disposable database, and restores the worker afterwards. Mock provider is enabled only for test runs. The production staging runtime disables mock provider. Browser and file-format UAT scripts in tests/ run from the authorized PC against the staging HTTPS URL; the scripts read generated staging credentials over authenticated SSH without printing them.

## Provider setup and release gates

Enter an API base URL, provider key and chosen model in AI Provider; select Fetch models, then Test & save. A successful real inference is required before the provider is active. Example base URL: https://ai.sumopod.com/v1. No real API key is shipped in source, image, or shared test accounts.

Staging is not a production-readiness claim. Remaining gates: real provider model capability and accuracy evaluation, email verification/reset delivery with configured Brevo credentials, independent security/load review, broader security review, and production historical data migration and reconciliation. Old payment/provider-pool tables and legacy source remain for migration preservation; legacy API paths are disabled by the V3 runtime. No hidden answer indicators or automatic submission are implemented.

See UAT-STAGING.md and ARCHITECTURE-AUDIT.md for verified evidence and remaining release gates.
