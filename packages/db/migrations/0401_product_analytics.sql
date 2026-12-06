-- Product analytics (ANALYTICS_API_URL, ADR 0274): on for every account until the person turns it off, in the
-- onboarding or under Settings › Your account. Without a collector nothing is sent, whatever this says.
ALTER TABLE "users" ADD COLUMN "product_analytics" boolean DEFAULT true NOT NULL;
