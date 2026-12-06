-- A GitHub pull request routine's filters (repositories, authors, paths, forks, runs per pull request a day); null: the
-- defaults.
ALTER TABLE "routines" ADD COLUMN "event_filter" jsonb;
