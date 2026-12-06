-- Documents that a user uploads to search in them with a proven-complete answer.
-- The text is stored so the index can be rebuilt after a restart; each document is
-- split into passages when the index is built, nothing else is kept.

CREATE TABLE IF NOT EXISTS "SearchDocument" (
  "id"        SERIAL PRIMARY KEY,
  "userId"    INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "title"     VARCHAR(255) NOT NULL,
  "content"   TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "SearchDocument_userId_idx" ON "SearchDocument" ("userId");
