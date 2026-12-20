-- Product analytics (ADR 0274): `product_analytics` becomes the person's choice alone, null until they make one, and
-- `product_analytics_ask` says what counts until then (the law asks first where they last opened the apps).
ALTER TABLE "users" ADD COLUMN "product_analytics_ask" boolean DEFAULT true NOT NULL;--> statement-breakpoint
-- deploy-safe: the previous version reads a null as on in `me` and as off when it sends, and writes none itself
ALTER TABLE "users" ALTER COLUMN "product_analytics" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "product_analytics" DROP NOT NULL;--> statement-breakpoint
-- True was every account's default, nobody's yes.
UPDATE "users" SET "product_analytics" = NULL WHERE "product_analytics";
