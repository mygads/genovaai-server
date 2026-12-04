-- Read-only inventory. No credentials, names, paths, prompts or answers are emitted.
BEGIN TRANSACTION READ ONLY;
SELECT jsonb_build_object(
 'users', (SELECT count(*) FROM "User"),
 'legacySessions', (SELECT count(*) FROM "ExtensionSession"),
 'legacyFiles', (SELECT count(*) FROM "KnowledgeFile"),
 'activeLegacyFiles', (SELECT count(*) FROM "KnowledgeFile" WHERE "isActive"),
 'filesWithoutExtractedText', (SELECT count(*) FROM "KnowledgeFile" WHERE "isActive" AND nullif(btrim("extractedText"),'') IS NULL),
 'fileSessionReferencesUnresolved', (SELECT count(*) FROM "KnowledgeFile" f WHERE f."sessionId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ExtensionSession" s WHERE s."userId"=f."userId" AND (s.id=f."sessionId" OR s."sessionId"=f."sessionId"))),
 'invalidSessionFileLinks', (SELECT count(*) FROM "ExtensionSession" s CROSS JOIN LATERAL unnest(s."knowledgeFileIds") x(id) WHERE NOT EXISTS(SELECT 1 FROM "KnowledgeFile" f WHERE f.id=x.id AND f."userId"=s."userId")),
 'ambiguousFileOwnership', (SELECT count(*) FROM "KnowledgeFile" f WHERE f."sessionId" IS NOT NULL AND (SELECT count(*) FROM "ExtensionSession" s WHERE s."userId"=f."userId" AND (s.id=f."sessionId" OR s."sessionId"=f."sessionId"))>1),
 'legacyChatRows', (SELECT count(*) FROM "ChatHistory"),
 'legacyRequests', (SELECT count(*) FROM "LLMRequest"),
 'legacyProviderConfigs', (SELECT count(*) FROM "CustomerLLMProvider"),
 'accountsWithNonzeroBalance', (SELECT count(*) FROM "User" WHERE balance<>0 OR credits<>0),
 'legacyPayments', (SELECT count(*) FROM "Payment"),
 'legacyCreditTransactions', (SELECT count(*) FROM "CreditTransaction"),
 'v3Sessions', (SELECT count(*) FROM "V3Session"),
 'v3Documents', (SELECT count(*) FROM "V3Document"),
 'v3Requests', (SELECT count(*) FROM "V3Request")
) AS inventory;
COMMIT;
