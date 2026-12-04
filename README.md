# GenovaAI V3

A BYOK study workspace for authorized practice and review. Each user selects one OpenAI-compatible provider and model; no shared application API key, credit pool, model rotation, or paid balance is used by the V3 runtime.

## Architecture

- Next.js workspace and V3 HTTP API; PostgreSQL 16 and tenant-scoped RLS.
- Separate durable document and agent workers; explicit session IDs, source-linked Markdown skills, evidence validation, bounded job retries.
- PDF, scanned PDF (offline Indonesian/English OCR), PPTX, DOCX, TXT, and Markdown. Text-only models receive OCR text for image review; visual diagrams require manual review or a tested vision model.
- Durable per-request model usage and stage timings; adaptive session polling and bounded operational cleanup. Exact arithmetic in Knowledge first mode bypasses the provider. No estimated tokens are presented as reported usage.
- Browser extension lives in the separate genovaai-extension repository; visible study review side panel, explicit submission and permission confirmation.

## Staging (manual)

Public URL: https://genova.genfity.my.id/workspace
Home server path: ~/genova-v3-staging
Docker project: genova-v3-staging

Build from an audited source snapshot without local environment files:
```sh
bash scripts/build-candidate.sh
docker tag genova-v3:candidate genova-v3:staging
docker tag genova-v3-web:candidate genova-v3-web:staging
docker tag genova-v3-worker:candidate genova-v3-worker:staging
bash scripts/staging-bootstrap.sh
```

Bootstrap is scoped to a directory named genova-v3-staging; creates local random environment credentials, runs migrations as a dedicated owner, grants restricted runtime and worker roles, seeds three staging accounts and starts the application. Do not run this against a production database. Existing staging account passwords are not overwritten. Read passwords privately from private/accounts.json on the home server (mode 0600).

The four running services are capped at 3 CPU / 5120 MiB combined. Web binds 127.0.0.1:18090; the existing home-server-genfity Cloudflare Tunnel routes the new hostname to http://genova-v3-web:8090 on the genfity-edge network. Database has no published host port. No automated CI/CD is enabled on this branch. Production and old database are not migrated.

For later releases, build the source in ~/genova-v3-candidate and copy the reviewed staging-promote.sh to the staging scripts directory. The promotion script backs up the database, retains rollback images, runs additive migrations, checks readiness and rejects promotion unless the unauthenticated V3 API responds 401. Run the HTTP and browser UAT after promotion.

## Verification

```sh
npm run typecheck
npm run test:v3
```

For disposable Linux integration tests on staging:
```sh
bash scripts/staging-regression.sh
python3 scripts/staging-uat.py http://127.0.0.1:18090
bash scripts/staging-restore-drill.sh
```

The regression runner temporarily replaces the agent worker with a resource-capped test container, creates a uniquely named disposable database, and restores the worker afterwards. Mock provider is enabled only for test runs. The production staging runtime disables mock provider. Browser and file-format UAT scripts in tests/ run from the authorized PC against the staging HTTPS URL; the scripts read generated staging credentials over authenticated SSH without printing them.

## Account flow
Register with name, email and password; accounts are active immediately. Email is only a login identifier and does not establish address ownership. No OTP, verification emails, SMTP or Brevo are required.
- Change password in Settings using the current password. All browser and extension sessions are revoked.
- Forgotten passwords are reset by a super administrator in Administration > Users > Reset password. The administrator must reauthenticate; passwords are never displayed or stored in audit logs. The new password must be delivered privately after verifying the person's identity independently.
- Normal administrators and customers cannot reset another account. Super administrators cannot use the reset endpoint on another super administrator or themselves; privileged recovery is a separate offline break-glass procedure.
- Old email verification/recovery API endpoints return HTTP 410 and old pages redirect to the workspace. Migration invalidates old tokens; historical verification timestamps remain for preservation.
- Passwords require 12 characters and at most 72 UTF-8 bytes. New accounts are customer-only.

## Provider setup and release gates

Enter an API base URL, provider key and chosen model in AI Provider; select Fetch models, then Test & save. A successful real inference is required before the provider is active. Example base URL: https://ai.sumopod.com/v1. No real API key is shipped in source, image, or shared test accounts.

Staging is not a production-readiness claim. Remaining gates: real provider model capability and accuracy evaluation, independent security/load review, and production historical data migration and reconciliation. Old payment/provider-pool tables and legacy source remain for migration preservation; legacy API paths are disabled by the V3 runtime. No hidden answer indicators or automatic submission are implemented.

See experiments/semantic-retrieval/README.md for the measured experimental multilingual retrieval benchmark (not enabled at runtime). See UAT-STAGING.md and ARCHITECTURE-AUDIT.md for verified evidence and remaining release gates.
