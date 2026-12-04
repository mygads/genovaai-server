# GenovaAI V3 — architecture and release audit

Date: 2026-12-04 WIB. Scope: backend, database, worker, dashboard, MV3 extension, manual Docker staging. Review is based on the current source, actual local/PostgreSQL tests and deployed staging; not a penetration-test certification.

## Architecture decision

Keep a modular monolith and separately scheduled document/agent workers. PostgreSQL owns tenant-scoped state, durable jobs and knowledge retrieval. Do not introduce Kubernetes, a message broker, a separate vector DB, multiple LLM keys, or an autonomous agent framework without a measured need. User-owned provider config is encrypted, one active model per account. Sessions have independent knowledge, questions, answers and revision fences.

## Verified strengths (historical baseline before the V3.0.2 account update)

- BYOK isolation, AES-GCM credential encryption with tenant binding, refresh token rotation and RLS; API and SQL tenant checks are tested.
- Job claiming with SKIP LOCKED, per-tenant execution serialization, idempotency, lease fencing and recovery.
- Source-linked Markdown skills from PDF, PPTX, DOCX, TXT, MD; Indonesian/English OCR. Original bytes are removed from screenshot requests on completion/failure. Text-only screenshot path exercised with a mock provider.
- New account pages share workspace design. Registration and reset tokens are hashed, expire, and are consumed atomically. Missing mail delivery is an explicit failure rather than a false success.
- Zero npm audit findings at the time of the tested lockfile. Prisma CLI remains v6 with pinned security overrides; the new migration and Linux build were tested.
- Staging uses a dedicated PostgreSQL role/database, HTTPS Cloudflare tunnel, four service limits (3 CPU/5120 MiB aggregate), and manual deployment with an isolated candidate image, database backup and previous-image rollback.

## Prioritized remaining work

| Priority | Finding from code / current evidence | Recommended change and acceptance test |
| --- | --- | --- |
| P0 | No live BYOK provider stored in staging. Mock model cannot establish answer accuracy. | Enter fresh Sumopod credential through AI Provider; compare deepseek-v4.1-flash-1017 and glm-5.3-flash on the same held-out practice dataset, record HTTP/model capability, structured output, p50/p95, real tokens, answer correctness and grounding. Never silently change model or use another user's key. |
| Closed | Email verification and email-based recovery are explicitly out of scope. | No mail service or OTP. Self password change and super-admin reset are covered by the V3.0.2 account tests. |
| P0 | Legacy code/schema remain behind GENOVA_V3_ENABLED=1; previous git history can contain removed uploads/signing key. | Reconcile and archive historical billing; migrate account/session knowledge with explicit mapping and backup; disable legacy paths by default before production. Rotate exposed signing keys/credentials; separately coordinate any history purge, no force-push to shared main. |
| P1 | Agent has bounded calls per solve, but retry budget applies to each job attempt; provider timeouts and OCR can accumulate, cancellation fences results but doesn't abort provider I/O. | Persist total deadline and token/call budget across attempts. Abort fetch on cancellation, support Retry-After/jitter, distinguish provider failure, schema repair, and verified disagreement. Test rate-limit/timeout/cancel/restart fault matrix. |
| P1 | Vision probe only requests OK from a tiny image, and actual vision request retrieves against the textual question (often generic). | Use a small known visual question for capability; extract question text from screenshot before retrieval even for vision. For diagrams retain image, don't treat OCR as visual reasoning. Test known visual answer, no-vision fallback, malformed/oversized and multilingual capture. |
| P1 | Retrieval uses exact/stemmed/fuzzy matching; skills represent sections, not fully semantic topic compilation. Current 32-question fixture is small and overlaps source terms. | Collect unseen paraphrases, negation, conflicting sources, OCR errors and numeric questions. If recall falls, add optional local multilingual embeddings + pgvector with tenant/session filtering and rank fusion; benchmark before enabling. LLM-assisted skill summaries should be versioned, source-bound and never replace originals. |
| P1 | Originals live in PostgreSQL; session archive retains docs and consumes quota. History lists 50, skill list 500, session limit 100. | Add archive/restore/permanent-delete UI with confirmation, retention policy, purge jobs, user quota display, pagination and backups. Evaluate object storage only when DB size or restore time justifies it. |
| P1 | UserSession lastUsed updates every authenticated call, including polling. Web/worker health and admin metrics are basic. | Debounce lastUsed updates, add job queue age, per-stage latency, retry/error metrics and alerting without prompts/keys, graceful worker draining, explicit readiness. Load test 10/25/50 concurrent synthetic tenants within resource caps; report p95, queue wait, RSS, DB locks. |
| P1 | Admin page shows aggregate account counts only. | Add paginated metadata-only user management and audit events, super-admin protections, account disable revokes sessions/jobs; no admin access to user provider keys, materials or answers. |
| P1 | Current RLS and SSRF checks are application-level plus database policies. Login throttle is per email/in memory. | Add reverse-proxy rate controls, trusted proxy boundaries, host egress restrictions, independent security review and abuse/fuzz tests, no shared cache across tenants. |
| P2 | Workspace is one large TSX component and API handler; dialogs lack formal focus trap, dashboard counters mix active session and total, request polling is repeated. Extension release currently separate artifact. | Split feature modules, use shared typed API contracts, accessible dialogs/keyboard/focus, consistent loading/errors/empty states, accurate counters, adaptive polling or SSE, signed/versioned extension download and release notes. |
| P2 | Database dump catalog verified, not a restore drill. Docker image includes build tooling and legacy source. | Test restore into disposable DB, create lean web and worker runtime images, keep migration/toolchain separate. Measure image size, cold start and memory before/after. |
| P2 | Semantic accuracy cannot be established by a second call to the same model alone. | Treat verifier as a consistency signal, verify literal citations and deterministic calculations, abstain on unsupported knowledge-only requests, record independent human-labeled accuracy. |

## Proposed quality targets (not measured release claims)

- Zero cross-tenant/session access in API, database and background jobs.
- Recall@5 >=95% on a held-out, representative bilingual corpus; report top-1 and MRR.
- >=95% correct grounded practice answers on a human-verified evaluation set, with no fabricated citations. Report uncertainty/abstention separately and compare against baseline.
- p95 ordinary text API (excluding model inference) under 300 ms under a specified workload; measure actual model latency separately.
- No unexpected worker restart/OOM, bounded queue backlog, clean cancellation and recovery under the 3 CPU/5 GiB runtime cap.
- Test backup restore, public HTTPS, account recovery, accessibility, all documented pages/actions and extension capture on supported Chrome versions before production promotion.

No automatic production deployment; main branch is source control only. Manual staging and production release gates are separate.

## V3.0.2 account policy update (2026-12-04)
The user explicitly removed the email-delivery release gate. Registration is immediate, with email as an unverified login identifier. No OTP, verification or email recovery. Self password change requires the old password, and super-admin reset requires reauthentication with a role-restricted target. Reset revokes sessions and produces a metadata-only audit event. Retired public APIs return 410. Legacy token columns are retained for migration safety, but existing verification/reset tokens are cleared. Identity confirmation for forgotten passwords is the super administrator's responsibility; never treat the email string as proof of ownership.
Verified locally: five account API tests, five browser workflow checks and seven public-route checks, all passed; full regression 38/38. Home-server SSH currently timed out, so no new staging promotion is claimed.

## V3.0.2 execution and operations follow-up
Implemented persistent actual provider token reports (missing reports remain unknown), per-stage timing, 24-hour aggregate administrative execution metrics, per-lease fencing before provider calls, cancellation-aware OCR, bounded operational cleanup (not user knowledge/history), adaptive polling with offline/hidden-tab suspension, and exact arithmetic without inference in Knowledge first. Local PostgreSQL migration and telemetry authorization, idempotency, stale lease, cleanup, arithmetic and regression tests passed. The local multilingual embedding experiment is deliberately separate from runtime: 11/12 cross-language recall@5 (91.7%) versus 2/12 lexical baseline, below the 95% target. Its small synthetic corpus is not sufficient evidence for production semantic retrieval.

Outstanding gates: staging promotion and Linux regression of this revision; independent security and production-equivalent load evaluation; broader semantic benchmark and tenant-scoped index; live BYOK accuracy/capability tests; historical production data reconciliation; complete UI/API modularization and extension signing. No email delivery gate remains. Local-only success is not production certification.
## 2026-12-05 follow-up
- Closed in staging: legacy routes fail closed independent of flag; explicit DB pool limits and retryable backpressure; actual disposable migration rehearsal; privacy page and store candidate package; Linux 48/48 and HTTP 38/38.
- Partial: 301-second 1,030/1,030 mock soak completed without DB OOM/restart; p95 exceeded 300ms. Local Windows Node application was not container-capped. E5-base multi-view improved to 77/84 recall@5 but remains below target; not deployed.
- Open: actual provider inference/accuracy and Chrome main-profile staging login (credential operation blocked); 30-60-minute production-equivalent soak and latency optimization; independent security review and historical key/credential rotation; source/target historical production backup reconciliation and original-file/history migration; official store submission and approval. See RELEASE-GATES.md and UAT-STAGING.md.
