DROP INDEX IF EXISTS "Auftrag_auftragNr_key";

CREATE INDEX IF NOT EXISTS "Auftrag_auftragNr_idx" ON "Auftrag"("auftragNr");
