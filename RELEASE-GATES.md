# Release gates and historical migration
## Read-only inventory
Run scripts/legacy-inventory.sql as a database owner on an approved read-only connection or restored snapshot. The report only emits aggregate counts. The staging inventory on 2026-12-05 had 3 users, 22 V3 sessions and 33 V3 documents; all legacy session/file/history/provider/payment/credit counts were zero. No historical production dataset was available; staging is not a source for a production migration.
## Migration policy
1. Freeze the old writer during an approved maintenance window, obtain a PostgreSQL backup plus the matching uploads directory, preserve both privately, record checksums, and restore into a disconnected rehearsal environment.
2. Map the legacy session database ID and external sessionId to deterministic V3 identifiers using the owner ID. Preserve the existing account IDs/password hashes only when importing into the restored clone; revoke legacy auth sessions. Do not merge accounts automatically by email with an existing V3 database.
3. Validate every KnowledgeFile reference against owner and session. Ambiguous, missing and cross-account references require explicit reconciliation. An extracted-text copy is not the original; prefer re-ingesting the approved original file with provenance. Do not import custom prompts as executable instructions. Unassigned legacy files require an owner-scoped decision.
4. Keep legacy requests/chat rows and financial records in an immutable restricted archive until a reviewed history mapping and balance/credit reconciliation have been approved. No fabricated V3 citations, no silent balance deletion. Existing provider secrets are not automatically reused; users reconfigure and test their own provider.
5. Compare source/target counts, hashes, per-owner/per-session mapping, failed imports, account status and historical archive. Test restore, negative isolation, and rollback before any production promotion.
6. Only run the production migration after the production owner identifies the exact source backup and target; do not point rehearsal tools at live data. No historical rows have been changed in staging.
## Live provider benchmark
tests/live-provider-uat.ts is an opt-in, bounded smoke benchmark for authorized practice with the two Sumopod models. Set GENOVA_LIVE_TEST_KEY using a private environment/secret mechanism, not source control or chat. The script only targets the staging domain and creates a separate synthetic account. It removes its configured provider after the run; archived test sessions are retained for review. Discovery was verified separately; actual inference was not completed because the credential-related operation was blocked. Do not mistake discovery or synthetic tests for measured model accuracy.
## Chrome release
A release ZIP and privacy statement are not Web Store approval. Publisher must verify the public privacy page, support contact, accurate data disclosures, required review credentials, screenshots, listing, and Google review. Do not include live user data, signing keys, or API keys in artifacts.

## Verified follow-up 2026-12-05
Linux regression 48/48 includes the migration rehearsal. The updated staging runtime 9aa12a8 passed promotion and 38/38 HTTP checks. Public privacy endpoint https://genova.genfity.my.id/privacy verified 200. Chrome V3.0.3 store candidate built, tested, and uploaded to a GitHub prerelease. No Web Store submission or production cutover occurred. The five-minute mock soak is documented in UAT-STAGING.md; latency and production-equivalent duration gates remain open.

## Runtime upgrade follow-up
Staging promoted ed3debd, compose e12d02e; Linux regression 48/48 and HTTP UAT 38/38. Node 26.14.0/Prisma 7.10.1/PostgreSQL 16.16 active. 300ms target passed in 10/25/50 short mock admission tests, not yet confirmed in a long production-equivalent run. Chrome candidate 3.0.4 published on GitHub. See UAT-STAGING.md for details.
