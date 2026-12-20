/**
 * Where the law asks for a person's yes before analytics keep anything on their device: the European Economic Area (the
 * EU's 27, with its regions Cloudflare names apart, and Iceland, Liechtenstein, Norway), the United Kingdom and
 * Switzerland.
 */
const CONSENT_COUNTRIES: ReadonlySet<string> = new Set(
  [
    ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU"],
    ["MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"],
    ["AX", "GF", "GP", "MQ", "RE", "YT", "MF"],
    ["IS", "LI", "NO", "GB", "CH"],
  ].flat(),
);

/**
 * Whether whoever sent this request is asked before product analytics (ADR 0274): always, unless Cloudflare
 * (`CF-IPCountry`) places them in a country outside `CONSENT_COUNTRIES`. No country (a server not behind it), its
 * "unknown" (`XX`) and Tor (`T1`) ask.
 */
export function asksFirst(headers: Headers | null | undefined): boolean {
  const country = headers?.get("cf-ipcountry") ?? "";
  return !/^[A-Z]{2}$/.test(country) || country === "XX" || CONSENT_COUNTRIES.has(country);
}
