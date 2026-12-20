# 0305. Identify an agent's tabs in Chromium

- Status: Proposed
- Date: 2026-12-12
- Extends [ADR 0303](0303-personal-browser-devices.md) and [ADR 0304](0304-browser-autonomy.md).

## Context

A person can ask an agent to open a site from a direct conversation. With several pages open, the person
needs to see which tabs the agent can use even while looking at another page.

## Decision

Use Chromium's native tab groups. Add the [`tabGroups` permission](https://developer.chrome.com/docs/extensions/reference/api/tabGroups)
to show the agent's name and the closest browser color. A group such as **Dev - agentes.chat** identifies
one agent in one window. Reuse a group only through a live grant to a member and check its current metadata.
Leave pinned tabs, split views and existing groups in place. Set a per-tab toolbar portrait and tooltip
so the indicator also works when grouping is unavailable.

Access still requires an explicit grant for the agent, tab and origin. The extension never infers a grant
from group membership, title or color. A same-site navigation can replace the document grant without
rearranging the tab. On release, reset the toolbar and ungroup only the granted tab if it is still in the
group the extension assigned. Store only tab and group IDs for indicator cleanup in session storage.
A worker restart clears stale indicators without restoring grants.

## Consequences

The browser may display a permission warning on installation or update. Browser settings govern whether
[groups are saved or synced](https://support.google.com/chrome/answer/2391819). Group IDs and the contents
of personal groups stay out of the device protocol. Moving a tab into or out of a group changes its position.
Use the sharing controls to grant or revoke access. Grouping failures do not stop an authorized task.
