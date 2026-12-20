# 0278. Link previews: the server reads what a page says about itself

- Status: Proposed
- Date: 2026-12-07 (amended the same day: §8, whose links are read; 2026-12-08: §9, websites' icons)
- Code: `packages/engine/src/link-previews.ts` (`createLinkPreviews`, `linkPreviewKey`, `LINK_PREVIEW_LIMITS`),
  `packages/engine/src/link-preview-scope.ts` (`mayPreviewLink`),
  `apps/server/src/routes/app/link-previews.ts` (`GET /api/app/organizations/{orgId}/link-preview?url=&messageId=`),
  `packages/client/src/api/queries.ts` (`useLinkPreview`), `LinkPreview` in `packages/client/src/api/types.ts`

## Context

Agents answer with links: posts they found, articles, videos, pull requests. A bare address says little ("which of
these three was the video?") and a long one wraps across lines. Chat apps show a card under a link: the page's title,
a line of its description, its picture and its site. That card has to come from the page itself, and someone has to
read the page to get it.

If each reader's app read the page, every page would learn who reads about it and from where, the moment a message
scrolls into view, and the web app would need every site to allow it (CORS). Reading it on the server keeps that
between the server and the page, once for everyone.

## Decision

1. **The server reads, the apps ask.** `GET …/link-preview?url=&messageId=` answers `{ preview }`: `title`, `description`,
   `siteName`, `image`, `icon` (each may be null), or `preview: null` when there is nothing to show. Members only
   (403 otherwise), 120 asks a minute per person (429), `Cache-Control: private, max-age=3600`. The apps ask through
   `useLinkPreview`, kept an hour, never retried: a card that doesn't come is no error to show.
2. **Guarded like any address someone else named.** https only, no user or password in it, every hop checked by the
   outbound guard (`assertPublicHttpsUrl`, then `outboundFetch`, pinned at connect time): no private, loopback,
   link-local or metadata address, before or after a redirect. Redirects are followed by hand, at most 4, each one
   checked again; a hop to another site is fine, since the request carries nothing of the person's. An http:// hop
   ends it.
3. **Only the head, briefly.** One GET with a crawler's user agent that says what it is (the one the agents' page
   reader uses), 5 seconds for the whole preview (page, redirects and an oEmbed answer), reading stops at `</head>`
   (or the body's start) or 512 KB, decoded with the charset the headers or `<meta charset>` name. Scripts, styles
   and comments are dropped before reading tags, so a tag written inside one never counts.
4. **What it reads.** Open Graph first, then the Twitter card, then the page's `<title>` and description; the icon
   the page declares (`apple-touch-icon` first, else the largest `icon`; null when it declares none; the card shows
   the site's `/favicon.ico`, as `SiteIcon` does). When the page gives no title or no picture, its
   oEmbed answer fills only what is missing: the one the page names (`<link rel="alternate"
   type="application/json+oembed">`), or a known provider's for sites that answer a crawler with no card (TikTok,
   YouTube, Vimeo, Spotify), through the same guard and at most 64 KB. No title means no preview.
5. **Outside text stays words.** Entities decoded, characters that hide or reorder text dropped (`cleanOutside`),
   spaces collapsed, the title cut at 200 characters and the description at 300 with "…". The apps draw them as plain
   text, never as markup. Pictures and icons are kept only as absolute https addresses.
6. **Kept in memory, per process.** Up to 2,000 previews by address (without its `#fragment`), the least recently
   asked dropped first: a day for a preview, an hour for nothing to show. Concurrent asks for one address share one
   fetch. Nothing is written to the database: a preview is about a public page, not about a workspace, and losing
   them on a restart only means asking again. Each replica of the Cloud keeps its own.
7. **Pictures load from their site.** The apps load `image` and `icon` straight from the page's site, as favicons
   already are (`SiteIcon`), without a referrer on the web. Proxying them through the server would hide the reader
   from the picture's host too, at the cost of serving every picture; left for later if it is wanted.
8. **Only links no agent made up.** An address can carry what its writer read, so drawing a message never makes the
   server or an app open one an agent composed (the rule of ADR 0117 and ADR 0217). The app sends the message's id, and
   the server reads the page only when the person reads that message, the address is in it, and (`mayPreviewLink`):
   - a person typed it: in that message (`ownTyped`, ADR 0250, quoted lines and answers given on an agent's card left
     out), or before it in the same conversation (its thread, the channel's latest 50 top-level messages); or
   - the agent's run got that exact address as a `web_search` result or opened it with `web_fetch` or its browser.

   What other tools return doesn't count: an agent can write an address somewhere and read it back. It is decided when
   the card is asked for, from the run's stored steps (`data.urls` of the web tools, `data.url` of the browser's), so
   nothing is added to posting a message. No `messageId` (an app from before this) means no preview. For the same
   reason a bare address's pill shows a globe, and a table's link and the card that asks for a secret show the site's
   letter, instead of loading the site's icon. The agent's browser cards load it only for a page the browser is on or
   opened (`opened` on the trail's step), never for an open that was refused or waits for an approval.

## Consequences

- A page that refuses crawlers, needs JavaScript to write its head, or answers slower than 5 seconds shows no card;
  its link stays as it is.
- A private page (one that needs a sign-in) shows no card, or its sign-in page's: the server never carries anyone's
  session.
- An agent's link it knew by heart, built itself, or took from mail, a connected app, another agent or an earlier run
  shows no card, unless a person typed it there. Agents' messages from before §8 show one only for links a person typed
  or their browser opened.
- The reader's app contacts the picture's host when it draws the card (decision 7); the page itself is never
  contacted from the app.

## Addendum, 2026-12-08: websites' icons from this server (§9)

Code: `packages/adapters/src/site-domain.ts` (`siteDomain`, `siteIconPath`), `packages/engine/src/site-icons.ts`
(`createSiteIcons`), `site-icon-find.ts`, `site-icon-picture.ts`, `site-icon-known.ts`, `link-preview-scope.ts`
(`messageSites`), `apps/server/src/routes/site-icons.ts`, table `site_icons`; `SiteIcon` on the web
(`apps/web/src/components/browser/SiteIcon.tsx`) and the phone (`apps/mobile/src/features/shared/SiteIcon.tsx`).

9. **Websites' icons come from this server, by registrable domain.** §7 and §8 left links with a globe or a letter:
   apps loaded a site's `/favicon.ico` themselves, and stopped where the site was one an agent wrote. Now no app loads
   an icon from anywhere but `GET /api/site-icons/<domain>.webp`, and that address names a site only by its
   registrable domain under the Public Suffix List, private section included (`docs.example.com` → `example.com`,
   `a.someone.github.io` → `someone.github.io`). An IP address, a single name, a name under no public suffix
   (`printer.local`, `db.internal`), `.arpa`, `.onion` or a suffix alone has no site: the letter, or the globe where
   one stood. A registrable domain is something someone registered beforehand, so nothing read can be written into it
   on the fly, as it can into a host name, a path or a query.
   - **Who makes the server ask a site.** A site is asked only once it is *named*: a link a person typed (in their
     message, by §8's rule), a page an agent's run found by a web search or opened (`messageSites`, from the message's
     own job), a login's website in the Vault (not one an agent saved), an address the person in control typed in an
     agent's browser, a link whose card a person opened. Besides those, a well-known site (`KNOWN_SITES`, about 1,300
     names of companies and institutions nobody can register again) is asked the first time someone signed in sees
     it. Any other link an agent wrote shows its letter or the globe, and the server never asks its site anything: an
     agent can't make it contact a domain of its choosing by writing it. Views never name any other site, even one
     already in the table: otherwise an agent's link to a resting site (named once, from any workspace) would wake it
     when read, or keep it asked daily, and so tell that site someone read the link, and when.
   - **From the site itself.** Its front page (`https://<domain>/`, then `www.`) through `getFollowing` (every hop
     checked by the outbound guard, at most 4 redirects, 12 s for the whole look), the icons its head names (raster
     ones near 64 px first, an SVG never, one for dark tabs never), then `/favicon.ico`. Only for a well-known site
     that answers none (sites that turn a server away), DuckDuckGo's icon service gets its domain; it was measured
     to fill 32 of the 42 such misses in 200 well-known sites (158 came from the sites). An outside service would
     learn which sites the workspaces name, the Vault's logins included, so no other site's name ever goes there.
   - **Only pixels are kept.** The file (512 KB at most, 2048×2048 pixels at most) is decoded (PNG, JPEG, WebP, GIF's
     first frame, BMP, an ICO's best picture, its bitmap kind drawn by hand) and drawn again as a WebP of at most
     64×64, 8 KB at most (about 1.8 KB on average). An SVG, HTML or anything else is no icon. Nothing the site sent
     reaches an app.
   - **Kept in Postgres, for everyone.** `site_icons` has one row per domain: the picture, where it came from with its
     ETag and Last-Modified, the misses in a row, when it was last looked at, when it is due, and when it was last
     named. No `org_id`: it says nothing of who named it. At most 50,000 rows (about 125 MB), the latest named kept;
     a row nobody named in 180 days goes (an hourly sweep, so naming sites by the thousand can't grow it for long).
   - **Refreshed once a day, in the background.** A named site is due a day after its last look, spread ±15% so sites
     named together drift apart; a sweep every 5 minutes takes the due ones (4 at a time; a newly named site starts at
     once, up to 8 per process). The next look asks the kept file again with `If-None-Match`/`If-Modified-Since` (one
     look in seven reads the page again). A site that fails keeps its old icon. A site with none is asked again after
     1 day, then 2, 4, 8, up to 30. A site nobody named in 30 days (for a well-known one, looked at) isn't looked at
     again until someone does; its icon is still served until its row goes. Whoever takes a site's turn moves its due time ahead in the same statement (`for update skip locked`), so
     one process asks one site at a time, however many replicas and people ask.
   - **Cached on every layer.** The answer is a plain picture with no cookie and nothing personal:
     `Cache-Control: public, max-age=86400, stale-while-revalidate=604800, stale-if-error=604800`, an ETag (304 when it
     matches, a CDN's weak tag included), the same address for everyone, `.webp` so a CDN caches it by default.
     Browsers and the phone (`expo-image`, memory and disk) keep it a day, the Cloud's CDN for everyone; behind those,
     each process keeps 2,000 answers in memory for an hour, then Postgres (one indexed read by primary key). "None"
     is kept an hour; a site not looked at yet is never kept (`no-store`), so its icon shows as soon as it comes. A
     view only reads: it never waits on a site. 1,200 a minute per address per process (429 past it).
   - **No flash.** The tile is drawn at its size before anything loads: empty while the picture comes, then the icon,
     or the letter (or globe) when there is none, remembered for the tab's life. The web loads the suffix list (about
     45 KB) apart from the first screen.
   - **Expected load at 2,000 workspaces.** About 20,000 distinct sites named (10 per workspace: their Vault, the sites
     their people and agents use), about 60% of them in use in a month: about 12,000 conditional requests a day to
     sites, most answered 304, under one a minute per replica on average, plus the first look at a few hundred new
     sites a day (2 to 4 requests each). Views: with the CDN in front, nearly every view is a cache hit there or in the
     browser; the server sees about one request per site and CDN location a day (tens of thousands), of which the
     process memory answers most, so Postgres reads stay in the low thousands a day.

### Consequences of §9

- A link's icon on any screen tells no site who looks at it, and only our own server ever asks a site, by its
  domain, at most about once a day.
- An agent's link to a site nobody named shows its letter or the globe for good, by design.
- The self-hosted server does the same with only Postgres; offline, the apps show letters.
- The Cloud's privacy policy names DuckDuckGo for web search; its icon service gets well-known sites' names only.
