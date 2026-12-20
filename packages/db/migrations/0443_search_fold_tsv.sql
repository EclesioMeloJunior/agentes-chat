-- Search's folded words, stored (`fold_tsv`): ranking computed them from the text of every matching document, which
-- made a run's context search about four times slower. A trigger keeps the column, as adding a generated one rewrites
-- the table. Rows from before it stay null here, so the migration doesn't hold the start: the boot backfill
-- (`backfillFoldedSearch`) fills them, and until it is done search still matches those through
-- "search_documents_fold_idx".
-- No transaction holds this migration (`migrateInSteps`), the indexes being built CONCURRENTLY: each statement stands
-- a rerun, and a cut-short build's INVALID index is dropped before the build that follows.
ALTER TABLE "search_documents" ADD COLUMN IF NOT EXISTS "fold_tsv" tsvector;--> statement-breakpoint
-- The same expression as "search_documents_fold_idx" and `foldedTsv` in the adapters' search.ts. Its own search_path, so
-- a write under another one (pg_restore --data-only runs with an empty one) still finds `search_fold`.
CREATE OR REPLACE FUNCTION search_documents_fold_tsv() RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $f$
BEGIN
  NEW.fold_tsv := to_tsvector('simple', search_fold(coalesce(NEW.title, '') || ' ' || coalesce(NEW.body, '')));
  RETURN NEW;
END
$f$;--> statement-breakpoint
-- deploy-safe: the trigger is this migration's own, dropped only to be made again on a rerun
DROP TRIGGER IF EXISTS "search_documents_fold_tsv" ON "search_documents";--> statement-breakpoint
CREATE TRIGGER "search_documents_fold_tsv" BEFORE INSERT OR UPDATE OF "title", "body" ON "search_documents"
  FOR EACH ROW EXECUTE FUNCTION search_documents_fold_tsv();--> statement-breakpoint
-- deploy-safe: only this migration builds these indexes, so the drop removes what a cut-short run of it left and nothing a running version has
DO $do$
DECLARE
  name text;
BEGIN
  FOR name IN SELECT c.relname FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
      WHERE c.relname IN ('search_documents_fold_tsv_idx', 'search_documents_fold_pending_idx') AND NOT i.indisvalid LOOP
    EXECUTE format('DROP INDEX %I', name);
  END LOOP;
END $do$;--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "search_documents_fold_tsv_idx" ON "search_documents" USING gin ("fold_tsv");--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "search_documents_fold_pending_idx" ON "search_documents" USING btree ("id") WHERE fold_tsv is null;
