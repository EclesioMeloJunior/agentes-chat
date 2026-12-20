-- An MCP sign-in's expected `iss` (RFC 9207): set when its authorization server says it sends one.
ALTER TABLE "oauth_states" ADD COLUMN "issuer" text;
