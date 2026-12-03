CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "V3Section_search_en_idx" ON "V3Section" USING GIN (to_tsvector('english', "title" || ' ' || "text"));
CREATE INDEX "V3Skill_search_idx" ON "V3Skill" USING GIN (to_tsvector('simple', "name" || ' ' || "description"));
