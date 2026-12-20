-- `issuer` is set for every MCP sign-in (an `iss` naming another is refused); this says its server always sends one
-- (RFC 9207), so a return without `iss` is refused too.
ALTER TABLE "oauth_states" ADD COLUMN "issuer_required" boolean DEFAULT false NOT NULL;
