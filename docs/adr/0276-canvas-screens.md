# 0276. Screens on a canvas: laid out by a browser, kept as their source

- Status: Proposed
- Date: 2026-12-05
- Amends: 0220 (§4 `add_html` on a canvas, §5 what an agent sees), 0196 (§8 a live file's assets)
- Code: `packages/adapters/src/page-layout.ts` (the request, the answer and the scripts that run in the page),
  `packages/adapters/src/machine-protocol.ts` (`browser.layout`, `browser.snapshot`, `BROWSER_LAYOUT_PROTOCOL`), the
  runner's `apps/server/runner/browser.ts` (`BrowserManager.layout`, `snapshot`), the engine's
  `packages/engine/src/live/screens.ts` (a screen's source, people's edits written back, placing and replacing it),
  `live/layout/browser.ts` (a browser's layout as pieces), `browser/renderer.ts` (the agent's browser as the
  renderer), `live/tools.ts` (`add_html`, `edit_html`, `capture_page`, `read_canvas {screen}`), and
  `packages/live/src/canvas/*` (`CanvasScreen` on a group, a piece's `src`, what keeps or ends a screen)

## Context

ADR 0220 lets an agent build a canvas the way it writes a web page: `add_html` lays the markup out on the server
(Yoga, the fonts' real widths) and turns it into the canvas's own shapes. For a diagram or a card it works. For a
screen of an app, the kind of prototype a team asks an agent for ("the Home with one more section"), it falls short
in two ways.

**It isn't what a browser shows.** The server's layout is a subset of CSS. Text never ends in an ellipsis
(`text-overflow`), nothing is clipped (`overflow: hidden`), `-webkit-line-clamp`, transforms, `position: absolute`
past one box and sticky headers are ignored. A list row's last message wraps onto the next row instead of ending in
"…", a badge sits on the wrong spot. The agent has no way to know the result differs from what it meant until it
looks at the picture, and nothing it can write fixes it.

**It can't be changed as a screen.** Once laid out, the markup is gone: the canvas keeps boxes and texts at fixed
places, grouped. Changing a word works; adding a row to a list, making a title longer or a sidebar narrower means
moving every piece below or beside it by hand, one `move` at a time. In practice the agent draws the screen again
from scratch, and whatever a person fixed on the old one is lost.

The pieces must stay the canvas's own (people select, recolor and comment on them; ADR 0220 §6 still holds: no
picture of a page). What changes is who lays them out, and what is kept after.

## Decision

### 1. A browser lays the screen out

`add_html` on a canvas (and the new `edit_html` and `capture_page`) asks the agent's own browser for the layout when
it has one: the runner's `browser.layout` (protocol 106, `BROWSER_LAYOUT_PROTOCOL`). On the agent's computer, in its
Chrome, the runner:

- opens a page in a browser context of its own (`Target.createBrowserContext`): no cookies, no history, nothing of
  the agent's tabs, gone when the layout is done;
- cuts it off the network (every request fails, `Fetch.enable` on all patterns): what it draws is only what it was
  sent;
- sets the viewport to the screen's width (and its height when the agent gives one: `100vh` is that height);
- loads the fonts it was sent as `@font-face` from data (the catalog's WOFF2 files the markup names, and the file's
  own fonts, ADR 0220 §1 and §2), and the canvas's text font (Source Sans 3) at a browser's 16px as the page's
  default (the server's layout takes the same, so a screen looks the same whichever laid it out); a family neither
  the catalog nor the file has is drawn in the canvas's text font, as the canvas will draw it, so lines break where
  they will on the canvas;
- writes the markup into the page, then runs the layout reader (`PAGE_LAYOUT_SCRIPT`): once the fonts are ready it
  walks the rendered page and returns what it drew, in CSS pixels from the page's top-left corner:
  - boxes with their background (a color or a two-color gradient), borders (all four alike) or one side's border as
    a line, corner radius, first shadow and opacity;
  - texts with their runs' marks (font, size, weight, italics, color, underline, letter spacing, capitals) and a
    line break wherever the browser broke the line, so the canvas draws the same lines; a text the browser cut with
    an ellipsis is the visible text and "…";
  - pictures and inline SVGs (their `currentColor` resolved), and form fields as their box and their value or
    placeholder;
  - what clipped them (`overflow` other than visible cuts what lies outside its box);
  - the elements in document order (each piece names its element), and the markup as the browser read it (its
    style sheets kept), which is what the screen keeps (§2).

Pictures are brought into the file before the layout, as `add_html` does (ADR 0220 §4: a Drive picture, one of the
file's, an https address through the outbound check, an icon, an SVG): the page gets a placeholder of each one's
natural size in its place, so it lays them out at their size without the network, and the markup keeps
`asset:<id>` for each one from then on (a later layout brings nothing in again).

A screen is at most 2000 px wide and 20,000 px tall, its markup at most 400,000 characters and 4000 pieces; the
layout's answer goes over the computer's socket (8 MB a frame). The whole layout is given 20 seconds.

When the agent has no browser it may use (no computer, the browser off for it, a runner older than 106, or the
layout failing), the server's own layout (ADR 0220 §4) is used, and the result says so. ADR 0220's layout also gains
what it lacked most (§7).

### 2. A screen keeps its source

What `add_html` placed on a canvas is a **screen**: its outermost group gets `screen: { source, w, h?, engine }` (a
`CanvasScreen`, `packages/live/src/canvas`):

- `source`: the id of the markup, stored as an asset of the file (ADR 0196 §8) of its own kind (`source: "screen"`,
  `text/html`). It is never served: the asset route serves pictures and fonts only, and the file's picture list
  leaves it out. It goes away with the file, like its pictures.
- `w`, `h`: the width it was laid out at, and the height when it was given.
- `engine`: `browser` or `server`, who laid it out.

Every piece of it records `src`: the element it came from (its place in the markup's document order, `-1` for the
page), and what was placed from it that a person may change: a hash of its text, its fill, its border color and its
text color. The page itself is one piece, a box the screen's size (its background, or none): the screen's top-left
corner, and what people grab to move it.

### 3. Agents change a screen by its source

- `read_canvas` shows a screen as one line (its group, name, size, pieces, how long its source is) instead of its
  pieces; `read_canvas {screen}` returns its source, with what people changed on it already written in (§5), as
  untrusted text like everything people wrote in the file.
- `edit_html {group, edits | html, w?, h?}` changes the source, by exact replacements (`{find, replace}`, each
  found exactly once, or the call says how many times it was) or as a whole, and lays it out again (§1) in the
  same place: same group, same name, same frame; the old pieces go, the new ones come in front. The result carries
  the picture of the screen as it looks now (ADR 0220 §5).
- `capture_page {x?, y?, frame?, name?}` puts the page open in the agent's own browser on the canvas as a screen:
  the runner's `browser.snapshot` (on the agent's current tab, only on its allowed sites like every read) reads the
  page's elements and the style rules that match them (sheets of other origins too, read through the browser's
  DevTools since the page can't read them, up to 2M characters; what still can't be read is named in the result),
  in an isolated world so the page's scripts see nothing, turns images into absolute addresses (brought in as in §1, through the outbound
  check: a picture behind a sign-in is left out and named), leaves scripts, frames, videos and canvases out, and
  returns the markup at the tab's width and height. It is then laid out like any screen, so a team's real page
  becomes a screen the agent changes word by word.

The prompt tells agents a screen is changed with `edit_html`, never rebuilt, and that a team's existing page is
captured, never redrawn by eye.

### 4. Who may lay out, and where

A layout is the agent's own browser working, under the same rule as its other browser commands: the agent may use
its browser (`browser:use`) and its computer serves one. Nothing of the agent's browsing reaches the layout (its own
context, offline); nothing of the layout stays on the computer. `capture_page` reads the agent's tab like
`browser_read`, with its allowed sites; a profile's tab (ADR 0110) is captured the same way, its sign-ins never
leaving that browser. The markup the agent writes reaches the model again only through `read_canvas {screen}`, as
untrusted text.

### 5. People's edits on a screen

A person changing a screen's text, fill, border color or text color keeps the screen: before the next `edit_html`
(and in `read_canvas {screen}`) those changes are written into the source (the element's text, or an inline
`background-color`, `border-color`, `color`), compared with what was placed (`src`). Anything the source can't say
the same way ends the screen, kept as plain groups as before this ADR: moving or resizing a piece inside it,
deleting or adding one, moving a piece out of it, changing a text's size or weight. Moving the screen whole keeps
it. These rules sit in the canvas's own operations (`packages/live`), so the apps and the tools follow them alike.
`edit_html` on a screen that ended says so and the agent works with its pieces.

### 6. Older apps and files

An app that doesn't know `screen` or `src` keeps them as they are and draws the pieces as before. Screens made
before this ADR are plain groups.

### 7. The server's layout, where no browser is

ADR 0220's layout gains `text-overflow: ellipsis` with `white-space: nowrap` and `overflow: hidden` (the visible
text and "…"), `-webkit-line-clamp` (the lines it keeps, the last ending in "…"), and clipping by a box with
`overflow` other than visible (what lies past it is cut or left out). Its pieces also name their element (`src`), so
people's edits are written back on its screens too.

## Consequences

- An agent's screen is what a browser shows, piece by piece, and stays editable: by the agent through its source,
  by people as pieces.
- A layout needs the agent's computer and costs it a page for a moment; without one the server's layout keeps
  working, with its limits.
- A screen's source is stored once per change (a few hundred KB at most), counted in the workspace's storage and
  purged with the file.
- What the source can't hold (a piece a person moved by hand) ends the screen instead of being lost silently.
