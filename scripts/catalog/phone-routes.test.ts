import { expect, test } from "bun:test";
import { join } from "node:path";
import { NOT_PICTURED, SHOTS } from "../../apps/mobile/pictures/screens";

const APP = join(import.meta.dir, "../../apps/mobile/app");

/** The phone app's screens: its route files, but the layouts, the special files and the measuring builds' previews. */
const routes = [...new Bun.Glob("**/*.tsx").scanSync(APP)].filter(
  (r) => !/(^|\/)_layout\.tsx$/.test(r) && !r.startsWith("preview/") && r !== "+native-intent.tsx",
);

test("every screen of the phone app is pictured, or screens.ts says why not", () => {
  const shot = new Set(SHOTS.map((s) => s.route));
  expect(routes.filter((r) => !shot.has(r) && !NOT_PICTURED[r]).sort()).toEqual([]);
  expect(Object.keys(NOT_PICTURED).filter((r) => shot.has(r) || !routes.includes(r))).toEqual([]);
});
