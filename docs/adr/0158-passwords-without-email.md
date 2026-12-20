# 0158. Passwords on a server that sends no email

- Status: Accepted. Amended 2026-12-02: signing in on another device with a one-time code or link (addendum below); 2026-12-12: sessions never end from disuse on a self-hosted server (90 days on the Cloud), and the sign-in page names the owner's way back in
- Date: 2026-11-09
- Amends: 0006 (password reset only by email), 0060 §6 (the owner key signs the desktop app's owner in)
- Code: engine `password-link.ts` (`issuePasswordLink`, `memberPasswordLink`, `passwordLinkByEmail`); server
  `routes/app/account.ts` (`POST …/members/{userId}/password-link`, `POST /me/password` replaces a password after a
  fresh sign-in), `auth.ts` (`onPasswordReset` on every server), `native.ts` and `main.ts` (`password-link`); web
  `pages/AuthPage.tsx` (the server line, the forgot step without email), `pages/MembersPage.tsx`
  (`PasswordLinkDialog`), `components/AddPassword.tsx`

## Context

A server that sends no email (the desktop app's own server, most self-hosted ones) hid "Esqueci a senha": the reset
link only travelled by email. Whoever forgot their password there had no way back in, and nothing said so. The
server's owner signs in on its computer without a password (0060 §6) but could not set a new one: a password could
only be added to an account that had none.

## Decision

1. **"Esqueci a senha" always shows.** Without email, its step says the way instead of sending: on the server the
   desktop app runs on this computer, "Continuar neste Mac" and then a new password; anyone else asks one of their
   workspace's owners for a new-password link.
2. **A workspace owner makes the link** (Membros › the person › "Gerar link de senha nova"): Better Auth's own reset
   token (a `reset-password:<token>` verification), so `/reset-password?token=` and `POST /api/auth/reset-password`
   take it as they take the emailed one. It works once, for an hour; a new one ends the earlier one. Refused on a
   server that emails (the person asks for their own), for oneself, for the server's owner (who signs in on its
   computer) and for anyone who also belongs to a workspace the actor doesn't own, so no owner takes over an account
   they don't answer for. The workspace's audit log keeps who made it, for whom and until when, never the link.
3. **The command line**: `agentes-server password-link <email> [--data <folder>]` (with the server stopped: its
   database is the folder's) and `main.ts password-link <email>` (Docker) print a link for that account. Whoever runs
   the server already reads its database.
4. **A fresh sign-in may replace a password** (`POST /me/password`, a sign-in in the last 10 minutes, as adding one
   needs): the owner after "Continuar neste Mac", or anyone who just signed in.
5. **What a reset does**: every server cuts off the AI apps and personal tokens the old password let in (0119) and
   every other session; only an emailed link confirms the address (an owner's link proves nothing about the mailbox).

## Consequences

- Nobody on a server without email is locked out for good: the owner through the computer, others through an owner,
  and the operator through the command line.
- An owner who can make a link can sign in as that member until they notice; the audit log and the rule about other
  workspaces bound it.
- The desktop app's owner needs no password to delete a workspace or the account either: a fresh Continue on this Mac
  is the proof there (ADR 0088 §2, amended 2026-11-14).

## Addendum (2026-12-02): sign in on another device

A person signed in on one device (often the server's owner on its computer, who has no password, or someone who
signed in with a provider on the phone) could hand a sign-in only to the phone app (the QR code of "Open on your
phone"). A laptop or a browser on it needed a password set first, at the computer.

1. **One sign-in, three forms.** `POST /api/app/phone-sign-in` (the route keeps its name) answers the one-time
   token and also `code`, the same sign-in as 8 characters to type (`ABCD-EFGH`, the connect links' alphabet, no
   letters people confuse). Both are stored as SHA-256 only, with the code's row pointing at the token's, so trading
   either spends both. As before: single use, 3 minutes, minted from a session and void once it ends, and the new
   session keeps that session's `createdAt` (it never counts as a fresh sign-in).
2. **"Open on another device"** (Settings › Your account) has two tabs: Phone (the QR code, as before) and Computer
   (the code, the steps and "Copy link": `<server>/desktop/handover#token=…`, which any browser opens; the token rides
   in the fragment only, which no server, proxy log or link preview receives). Each tab mints its own sign-in. An
   account with no password is offered "Add a password" there, and on the desktop app's server it is offered in
   Settings › Server and at the end of Run here, in the signed-in window.
3. **"Have a code?"** on the sign-in page takes the code (`POST /api/auth/sign-in/code { code }`), typed in any case,
   with or without the dash. Tries are counted per network (10 in 15 minutes) and per code (5 in 15 minutes); past
   either the answer is 429 `TOO_MANY_CODE_TRIES` with `Retry-After`. A wrong, used or expired code is 401
   `SIGN_IN_CODE_INVALID`. 31^8 codes, 3 minutes each and these counts make guessing hopeless. The desktop app on
   another computer loads the same page, so it takes the code too.
4. **The phone app** has "Sign in on a computer" in Conta: the same code and Share for the link.
5. **Who may:** any member, for their own account only. Nothing here names another person.
6. **Recorded:** every trade of a sign-in minted from a session (the QR code, the link, the code) writes
   `auth.signed_in_other_device` to the audit log (how, the browser's family, the system and the address, never the
   token or code) and a `new_sign_in` row in their inbox, both in the workspace the giving device had open (else their
   first) and no other, so the address never reaches a workspace that has no part in it: "New sign-in to your account: Chrome 142 · Windows · 203.0.113.7". It opens Your account,
   where a new password ends every other session. The owner key's and an approved request's sign-ins are not
   recorded this way: they are that person's own first sign-in.

The code is a bearer credential for 3 minutes, so it can be phished like any one-time code. Approving a sign-in from
a device already signed in is the stronger design, kept for later if the code proves risky.

## Addendum (2026-12-12): the run-here owner on another computer

The owner's window on a laptop was signed out after 7 days without use (Better Auth's default), and the sign-in page
asked for an email and, for the owner's, said to add a password: the code was a quiet link under the field.

1. **Disuse never ends a session on a self-hosted server; on agentes.chat Cloud it does after 90 days.** A session
   is renewed at most once a day while in use (`session.expiresIn`, `updateAge` in `auth.ts`, from
   `sessionIdleSeconds`), for every account and every client: the desktop app's windows, the phone and the browser.
   A self-hosted server's owner may have no password and no email to come back with, often alone on the server, so
   a quiet month must not lock them out. `SESSION_IDLE_DAYS` sets another limit (0 = never). "Never" is 400 days, the
   longest a cookie may last (Better Auth refuses more): renewed daily while used, only a year with no use ends it. The Cloud is told apart the way
   the rest of core does (`isAgentesCloud(PUBLIC_URL)`). Nothing caches a session (`cookieCache` off), so signing
   out, a new password, a block and deleting the account still end it at once. There is no list of signed-in
   devices yet.
2. **`ownerOnItsComputer`** in `GET /api/app/auth-config` (`OWNER_KEY_SHA256` is set). In a window that is not on
   that computer, the email step's line says where the code is made (Your account › Open on another device ›
   Computer) and "Have a code?" is a button, not a quiet link. It keeps that name because the code's dialog
   (Open on another device, the phone's Sign in on a computer) says to choose it. The phone's email step says
   Open on another device › Phone and links its QR scanner.
3. **An account with no password on a server that sends no email** gets the general line ("On a device where
   you're signed in…"), not the owner's: it may not be the owner's account, and the owner's code would sign in the
   owner. "Have a code?" is its first button; the phone's is its QR scanner.
