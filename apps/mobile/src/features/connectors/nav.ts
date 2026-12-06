/**
 * Where Connectors' screens stand: routes under `/connectors`, pushed over the app's screens (from You, an agent's
 * page, a card in a conversation). From the iPhone's toolbar Connectors opens in a section sheet (`features/dock`),
 * whose stack holds the same screens: the same links from a screen inside it land inside it, expo-router ranking the
 * sheet's copy of a route first there.
 */
export const CONNECTORS = "/connectors";

/** A screen of Connectors (`""`, `"/category"`, `"/<id>"`) with its params. */
export function connectorsHref(path: string, params: Record<string, string | undefined> = {}) {
  const query = Object.entries(params)
    .filter((pair): pair is [string, string] => pair[1] !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return `${CONNECTORS}${path}${query ? `?${query}` : ""}`;
}
