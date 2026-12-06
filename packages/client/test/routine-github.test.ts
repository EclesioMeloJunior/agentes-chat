import { expect, test } from "bun:test";
import { githubFilterOf, runsPerPrOf, sameGitHubFilter, splitLogins, splitRepos } from "../src/lib/routine-github";

test("typed lists: repositories (an address works), usernames (an @ is dropped), and what isn't one", () => {
  expect(splitRepos("octo-org/app, https://github.com/octo-org/web.git octo-org/*")).toEqual({
    valid: ["octo-org/app", "octo-org/web", "octo-org/*"],
    invalid: [],
  });
  expect(splitRepos("just-a-name").invalid).toEqual(["just-a-name"]);
  expect(splitLogins("@octocat ci-bot[bot] bad!name")).toEqual({
    valid: ["octocat", "ci-bot[bot]"],
    invalid: ["bad!name"],
  });
  expect([runsPerPrOf("3"), runsPerPrOf("0"), runsPerPrOf("51"), runsPerPrOf("2.5")]).toEqual([3, null, null, null]);
  expect(sameGitHubFilter(githubFilterOf(null), githubFilterOf({ maxRunsPerPr: 5 }))).toBe(true);
});
