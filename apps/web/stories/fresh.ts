/**
 * Forgets what the browser kept from the story before (its local and session storage), as a fresh browser starts.
 * Storybook's own keys share the origin and stay.
 */
export function forgetStorage(areas: Storage[] = [localStorage, sessionStorage]) {
  for (const area of areas)
    for (let i = area.length - 1; i >= 0; i--) {
      const key = area.key(i);
      if (key !== null && !/storybook/i.test(key)) area.removeItem(key);
    }
}
