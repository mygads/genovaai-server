# GenovaAI V3 staging UAT — 4 December 2026 (WIB)

Environment: Ubuntu home-server-genfity, Docker Compose project genova-v3-staging, PostgreSQL 16, separate database/runtime/worker roles, public HTTPS at https://genova.genfity.my.id/workspace. Manual staging only; original production database and deployment were not modified.

## Verified results on the latest runtime candidate bdcf79d

| Suite | Result | Evidence |
| --- | --- | --- |
| Windows automated regression, real PostgreSQL local test DB and mock provider | 28/28 pass | .genova-v3/final-regression.log |
| Linux automated regression, disposable PostgreSQL database and mock provider | 28/28 pass | ~/genova-v3-staging/uat-candidate.log |
| Staging HTTP API, three accounts/roles | 38/38 pass | ~/genova-v3-staging/uat-final-http.log |
| Chromium dashboard and MV3 extension via public HTTPS | 14/14 pass | .genova-v3/staging-browser-final.log and test-results/staging-public/ |
| New public account screens and security negative paths | 7/7 pass | .genova-v3/staging-account-browser.log |
| Real HTTPS document processing, six formats | 18/18 pass | .genova-v3/staging-formats-final.log |
| Build backend candidate and extension | pass | ~/genova-v3-candidate/build-retry.log and extension build/release |
| npm audit, full dependency tree | 0 findings in both repos | npm audit output |
| Migration, backup catalog verification, manual promotion and HTTPS health | pass | ~/genova-v3-staging/promote.log |
| Docker caps and runtime after UAT | 3 CPU / 5120 MiB; all 4 running, 0 restart and 0 OOM | docker inspect and stats |

Windows and Linux suites overlap, as do UAT assertions: do not add them as independent test coverage. Previous local 9-scenario mock browser test was not rerun in this cycle. Live model accuracy and real email delivery are not established by these results.

## Additional measurements

- Retrieval benchmark on 16 synthetic knowledge sections and 32 bilingual questions: top-1 31/32 (96.875%), recall@5 32/32 (100%), MRR@5 0.984. Query time for all 32 in the Linux regression was 155ms; Windows 1187ms. Small fixture with source-word overlap, not an independent representative corpus.
- Linux mock workload: 32/32 completed across 8 tenants, 4 workers, recovered expired lease; 944ms processing interval. Windows same test 4645ms. Not production AI throughput or end-user latency.
- Idle post-UAT snapshot: web 90.23MiB, agent 170.6MiB, document 303.4MiB, PostgreSQL 76.5MiB (approximately 641MiB combined, not peak).
- Account tests cover hashed/expiring/one-time tokens, concurrent reset, session revocation, unconfigured/failed email, origin checks; browser validates missing email config explicitly. Actual SMTP/Brevo delivery untested.
- Screenshot OCR request with text-only mock provider completes and clears bytes; invalid image safely fails. Browser capture with real model and vision accuracy remain untested.

Initial Linux build failed with npm ECONNRESET and retry succeeded. Account-browser initial selector matched both Next route announcer and application alert; selector was scoped and all seven checks passed on rerun. Prisma security overrides were tested by migrations, typecheck, build and regression. No automatic production deploy is enabled.

## Remaining release gates

See ARCHITECTURE-AUDIT.md for prioritized findings and acceptance tests. No live BYOK credential in staging; model tests remain blocked until user configures key through UI. The original email-delivery requirement is superseded by the V3.0.2 account policy below. Further representative semantic/retrieval and answer evaluation, full scale/load and security assessment, legacy data reconciliation and production promotion remain open. A verified backup catalog is not a restore test.

## Rollback

Before promotion the database dump was written with mode 0600 and catalog validated, and previous image retained as genova-v3:rollback-20261203-231505. Use the documented staging-promote.sh process for future updates. Rollback preserves additive migrations and restores the previous image/Compose file; restore a backup only after separate verification and approval. Do not alter other Docker projects, tunnel routes or production data.

## 2026-12-04 account policy follow-up
Previously deployed runtime fbe6b09: Linux regression 36/36; staging HTTP 38/38; public browser/MV3 14/14; public account 7/7 (old policy); six document formats 18/18; local archive/admin browser 7/7; restore drill passed. Source pushed to main. Latest account change is a distinct candidate, not yet promoted.
New account policy local evidence: 38/38 regression including 5 account/password tests; Chromium account workflow 5/5; account route/UI/security checks 7/7. Local migration succeeded. SSH staging timed out, HTTPS health returned 200 for the previous deployment. No email delivery test is required by the new policy.

## 2026-12-04 telemetry and execution follow-up
The V3.0.2 account policy and subsequent execution changes passed TypeScript and all 42 local regression tests against PostgreSQL with a mock provider, including token counter validation, lease fencing, per-stage timings, aggregate authorization, operational cleanup, arithmetic, OCR and cancellation. In the final rerun all synthetic workloads completed: 10/10, 25/25 and 50/50; measured API p95 was 285.6, 233.6 and 352.9 ms respectively (50-tenant target of 300 ms not met). Eight-tenant recovery workload completed 32/32. The prior small retrieval fixture remained 32/32, but the independent cross-language experiment was only 11/12 recall@5; it is not enabled in runtime. Live provider quality and production-equivalent load are not certified. The latest staging deployment remains the earlier revision pending SSH connectivity; the local account and telemetry migrations are verified separately.
## 2026-12-04 actual server and installed Chrome UAT
Deployed runtime: a6b37d4 (V3.0.2, including non-root Docker source ownership fix). Extension source: 382ea5e (V3.0.2).
- Initial Linux candidate regression failed EACCES on /app/package.json because a private-umask source snapshot was copied as root. The previous staging runtime was restored by the test trap. Fixed COPY ownership and made only the synthetic mounted test source readable; credentials and backups remain private.
- Rebuilt all three candidate images. Linux disposable PostgreSQL regression: 42/42. Staging promotion backed up the database, verified the backup catalog, ran additive migrations, and started four services. Internal HTTP UAT 38/38; public HTTPS account screens 7/7; public dashboard/MV3 14/14; six file formats 18/18. Restore drill passed in an isolated database. Public health 200. Four containers showed restart count 0, OOMKilled false, combined limits 3 CPU and 5120 MiB.
- Linux mock load: 10/10, 25/25, 50/50 complete; API p95 397.8, 145.2, 349.6 ms respectively. The 300 ms target remains unmet for 10 and 50 tenants. Eight-tenant recovery 32/32; small bilingual retrieval fixture recall@5 32/32. No real-model accuracy claim.
- Actual Windows Chrome profile: installed unpacked extension, logged in to isolated local mock fixture, selected private study session, opened synthetic practice page tests/fixtures/practice.html. Initial Ctrl+Shift+G conflicted with Chrome Find Previous. Replaced default with Ctrl+Shift+Y; display actual command binding, configure via browser settings. Fixed contradictory tab-window query and guard against browser/extension-page capture. Extension tests 3/3, build passed; reloaded installed version 3.0.2. Real Chrome button and hotkey capture both yielded preview; explicit consent enforced; two mock screenshot requests completed, local OCR used, image bytes purged. History and second-session isolation verified. Real selection context-menu produced a draft without auto-submit. Public HTTPS MV3 login was verified in the isolated Chromium UAT; actual Chrome local test was signed out and server set to GenovaAI staging. Real Chrome staging login was not performed because credential-related tool operation was blocked.
- Open gates: user-owned live provider configuration and real inference/accuracy benchmark; representative semantic retrieval; production-equivalent load and independent security review; legacy production data migration and reconciliation; Chrome Web Store/signed distribution. No production cutover or certification.
## 2026-12-05 release-gate follow-up
Deployed runtime revision: 9aa12a8 (server package 3.0.2); extension candidate: 162cab9 (3.0.3).
- Windows Docker Desktop had stopped; the prior interrupted soak did not establish a production OOM. Recreated a disposable loopback-only PostgreSQL container with 0.55 CPU/1024 MiB, fixed startup readiness to check TCP rather than the temporary init socket, and applied all 12 migrations.
- Local regression: 45/45 after preserving Knowledge only zero-call abstention. Full Linux candidate regression: 48/48, including two legacy mapping tests and the actual disposable PostgreSQL legacy rehearsal (dry-run, two idempotent imports, processing, tenant isolation, preservation of original legacy rows and financial values). Candidate Docker web/worker/toolchain builds passed; backup and manual staging promotion passed; HTTP UAT 38/38.
- Database pools bounded to 8 for runtime web and 4 for each worker; known connection exhaustion returns 503 with Retry-After. Retired API routes now fail closed regardless of V3 flag; access tokens remain 15 minutes; JWT claims and logging tightened. Query rewrite fallback is allowed in Knowledge first Auto/Deep when no relevant source is found; Knowledge only still abstains without a call.
- 301-second local synthetic soak, 37 rounds, 1,030/1,030 completed, 0 failed; API p50 416.2ms, p95 1051.1ms, p99 1578.8ms, batch p95 9221.9ms, process peak RSS 191 MiB; 4 logical workers and 10/25/50 tenants. Disposable DB running, OOM false, restart 0, removed after test. Node ran on Windows, not in a capped Linux application container; this is a 5-minute mock soak, NOT a production-equivalent 30-60-minute certification. Linux regression API p95 for 10/25/50 tenants: 500.5/138.6/638.0ms; 300ms target not met consistently.
- Public HTTPS checks: health 200, privacy 200, unauthenticated V3 sessions 401, retired gateway/payment/login 410. All four staging containers running, restart 0, OOMKilled false, configured limits sum to 3 CPU and 5120 MiB.
- Current npm advisory scan: server production dependencies 0, extension all dependencies 0. Tracked sensitive-path scan 0 in both current trees; historical sensitive-path count 1 in each. Path scan does not establish absence of leaked secrets; no independent security assessment or history rewrite performed.
- Read-only staging inventory before promotion: 3 accounts, 22 V3 sessions, 33 V3 documents; zero legacy sessions, files, requests, chat history, provider configs, payments, credit transactions, or nonzero balance accounts. No historical production source backup was available. Rehearsal imports labeled extracted-text copies only, preserves old history/billing/provider records, does not recover originals or perform production migration.
- Extension V3.0.3: 4/4 scope tests, HTTPS-only store build, ZIP/checksum, isolated Chromium startup, endpoint selector, privacy disclosure, responsive viewport passed. Prerelease uploaded at https://github.com/mygads/genovaai-extension/releases/tag/v3.0.3. Public privacy page available at /privacy. The previously installed 3.0.2 in the main Chrome profile was not changed; full real-account/model UAT and Chrome Web Store submission/review remain separate gates.
- Live Sumopod discovery from previous turn: 59 model IDs, both requested models present. Inference benchmark harness prepared (15 synthetic cases per model); credential-related execution was blocked, not rerun. No real-model accuracy or production quality claim.

## 2026-12-05 runtime upgrade
Runtime source ed3debd; compose/database patch e12d02e; extension fa65ea3 (3.0.4).
- Checked npm registry: Next 16.5.0 and server React 19.3.1 already latest. Migrated Prisma 6.19.3 to 7.10.1 (new generated TS client and pg driver adapter), Node 22 to active LTS 26 (running 26.14.0), TypeScript to 6.0.3, Tailwind 4.3.5, JOSE 6.2.19, Lucide 1.88.0, mammoth 1.13.0, tsx 4.23.15 and other resolved dependencies. Prisma CLI 8 is RC; not used. TypeScript 7 incompatible with eslint-config-next <6.1. ESLint 10 conflicts with Next's bundled plugins; resolved to 9.39.5. npm peer tree valid, typecheck passed, production npm audit zero findings. ESLint 9 is deprecated; future compatible lint-stack upgrade remains needed.
- Initial Windows Prisma 7 regression 48/48; all 12 migrations applied to disposable DB; 63-second mock soak 205/205, p95 2193.3ms while other work ran. Not a performance improvement claim.
- Reduced admission round trips with scoped session/provider metadata/queue query and combined transaction-local RLS/advisory lock in admission and worker fencing. Linux regression 48/48 with all three candidate images built. 10/25/50 tenant mock API p95 181.4/106.6/154.5ms (previous Linux 500.5/138.6/638.0ms); 85/85 requests complete, all three short-fixture p95 below 300ms. Not a real provider or long-duration latency claim.
- Patched live staging PostgreSQL 16.15 -> 16.16 after validated backup, same-major rollback image and account count comparison. Pinned compose image to 16.16-alpine. PostgreSQL 19 requires independent major migration rehearsal; not applied to live volume.
- Staging promotion succeeded; HTTP UAT 38/38, four containers healthy, 3 CPU/5120 MiB configured limits, restarts 0, OOM false; public health 200.
- GTE multilingual base experiment: 84 synthetic questions, passage recall@5 74/84 (88.1%), multi-view 71/84, p95 query 110ms, RSS 723 MiB. Below E5-base multi-view 77/84; not deployed. Target 95% still open.
- Extension upgraded to React 19.3.1/Vite 8.4.1/CRXJS 3.0.0/TypeScript 6.0.3; fixed deprecated baseUrl and native Vite imports. Four unit tests, store build, Chromium startup/privacy/HTTPS-only checks, npm audit zero findings. GitHub prerelease v3.0.4 published. Copied candidate files to the existing Chrome unpacked installation with a backup; reload UI could not be identified, so running main-profile version and staging login were not verified.
- Added scripts/docker-capped-soak.cjs and renewed synthetic fixture tokens for 30-60 minute tests. Uses internal network, disposable database, total 3CPU/5GiB, in-process handlers and four logical workers, sample stats and auto cleanup. This is not full production HTTP or live inference. Do not declare long soak passed without final CAPPED_SOAK_RESULT.
- Credential-related operations remained blocked; real Sumopod inference/accuracy not executed. Independent human review, live-account Chrome UAT, Web Store submission/review, and production historical data migration remain open.

## 2026-12-05 — Separate administrative workspace rollout
- Server runtime 3.0.4, source revision 5c4561a77e19a71a7d3fe623930f68a0ca5c7848. Extension 3.0.5, source revision 3355d29bc46cb25ef2d5cdb93aa47ebba2513956.
- All three candidate images built; Linux disposable regression 48/48 passed; 13th migration (20261205170000_admin_workspace) applied to staging and verified finished, not rolled back. Disposable databases removed.
- Staging promotion succeeded; validated backup private/backup-20261205-101553.dump and rollback image tags retained. Runtime web image 05f3cd6b9b05, worker be456e0828df; four services active, 0 restarts/OOM, 3 CPU/5120 MiB configured limit. One existing Super Admin account preserved, no recreated test accounts, pending jobs 0.
- Public HTTPS /api/health, /workspace, /register and /privacy 200; unauthenticated sessions/provider/admin users 401; retired gateway 410. Public ZIP 3.0.5 SHA-256 cb0e356437ea97b80cdc78d95cd8f66042b678402725a483bbc70f144784ebb2 matched release.
- Chromium public smoke: 5/5 checks (deployed role guidance, mobile no overflow, protected endpoints, exact ZIP digest, no page errors). Run npx tsx tests/public-release-smoke.ts from server repo. Separate local browser UI fixture 6/6 and extension unit tests 4/4.
- Existing Super Admin credential unchanged. Authenticated live-account operations and new positive account-edit/delete API paths remain incompletely verified; public smoke is not full authenticated UAT. Real AI inference, semantic retrieval target, long soak and independent security audit remain open.
