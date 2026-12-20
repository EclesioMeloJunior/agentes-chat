import type { TFunction } from "i18next";
import type { ConnectorDef, ScopeGrant, ScopeInfo } from "../api/types";

/**
 * Agent permissions in two layers (ADR 0016): built-in scopes, plus the scopes of
 * each connector the organization connected. The server checks every grant
 * against its catalog; this only shapes it for the screens.
 */

export const grantKey = (g: ScopeGrant) => `${g.connectionId ?? ""}|${g.scope}`;

/** i18n key of a scope or connector id (`github:pr.merge` → `github_pr_merge`, `meta-ads` → `meta_ads`). */
const safe = (id: string) => id.replace(/[^a-zA-Z0-9]/g, "_");

/** Our translation of a known scope, or the server's (English) text. */
export function scopeText(t: TFunction, scope: ScopeInfo) {
  const tt = t as unknown as (key: string, options: { defaultValue: string }) => string;
  return {
    label: tt(`scopes.${safe(scope.id)}.label`, { defaultValue: scope.label }),
    description: tt(`scopes.${safe(scope.id)}.description`, { defaultValue: scope.description }),
  };
}

/** A built-in tool's label and description in the app's language (keyed by tool name), or the server's English. */
export function builtinToolText(t: TFunction, tool: { name: string; label: string; description: string }) {
  const tt = t as unknown as (key: string, options: { defaultValue: string }) => string;
  return {
    label: tt(`builtinTools.${safe(tool.name)}.label`, { defaultValue: tool.label }),
    description: tt(`builtinTools.${safe(tool.name)}.description`, { defaultValue: tool.description }),
  };
}

/** The connector's name in the app's language: the brand, plus what a variant is ("Supabase (somente leitura)"). */
export function connectorName(t: TFunction, def: Pick<ConnectorDef, "id" | "label">) {
  const tt = t as unknown as (key: string, options: { defaultValue: string }) => string;
  return tt(`connectors.names.${safe(def.id)}`, { defaultValue: def.label });
}

/** Where one signs in: the brand, without what a variant is ("Supabase (read-only)" → "Supabase"). */
export const connectorBrand = (def: Pick<ConnectorDef, "label">) => def.label.replace(/\s*\(.*\)$/, "");

export function connectorDescription(t: TFunction, def: ConnectorDef) {
  const tt = t as unknown as (key: string, options: { defaultValue: string }) => string;
  return tt(`connectors.descriptions.${safe(def.id)}`, { defaultValue: def.description });
}
