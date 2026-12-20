# 0300. Temporary public Drive links

- Status: Superseded by [0302](0302-public-drive-access.md)
- Date: 2026-12-12
- Extends ADRs 0111, 0157, 0196 and 0202

## Context

A publisher can fetch a video from a URL but cannot join the workspace. A reviewer outside the workspace needs to
browse the tabs of an Excel workbook. Both need a way to open exactly what the person agreed to send, for a limited time.

## Decision

A person with permission to change a file's sharing can publish its current version. An administrator can also publish
a folder or the shared Drive. A collection contains at most 5,000 saved versions of workspace-wide files stored directly
in the Drive. It excludes conversation files, including public channels. Adding or replacing a file later has no effect
on those versions. Making a file private removes it from those collections. A file moved outside a published folder
cannot be read through that folder. An individually published file has a separate switch. Deleting a file removes its
individual address and its entries in collections.

The sharing control shows the destination and the number of files. Publishing is an explicit action, separate from
saving workspace permissions or copying an internal URL. An agent with `drive:write` can ask for the same operation
using `request_public_link`. Only a person who requested it in the app can confirm it. The tool checks the person's
permissions and the agent's own visibility. Its server-resolved digest binds the approval to the selection, versions,
existing public link and, for one live file, the head of the document. A changed selection needs another review.
The same check applies to publishing from the sharing control.

The URL is `/s/<code>`. The code is a 128-bit value derived from a fresh random link ID and a dedicated secret using
HMAC. The lookup stores its SHA-256 digest. An authorized manager can copy the address again. A link expires after
one minute to seven days. Changing the remaining time keeps its address. Replacement and revocation invalidate
the old one. Every read checks expiration, the publisher's current permissions and file availability. The visitor
needs no account. The public listing exposes opaque item keys and display metadata. It omits organization, member,
artifact, channel and storage identifiers. The server's request log redacts these paths.

The short URL serves allowlisted image, audio and video bytes directly, with HEAD and byte ranges. Storage credentials
and signed object URLs stay on the server. Other files open a standalone, read-only web entry. It can show a workbook,
an office preview, a folder tree or a download. The entry loads no session, analytics or offline cache. Arbitrary
uploads download as attachments. Responses request no storage, indexing or referrer information.

## Consequences

A recipient can forward a link or save a copy. Revocation and expiration prevent future server reads. A collection
must be published again to include later additions. Replacing the server secret invalidates these links.
A public server and its reverse proxy must serve the short path, the public read API and the built viewer.
