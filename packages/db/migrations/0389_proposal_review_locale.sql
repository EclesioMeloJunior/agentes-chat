-- The app language the agent's review wrote its line in for people (ADR 0219): the apps show only a line written for
-- them; rows from before have none.
ALTER TABLE "context_proposals" ADD COLUMN "review_locale" text;
