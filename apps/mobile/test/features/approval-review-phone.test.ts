import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { approvalPhase, PHASE_STATUS } from "@agenteschat/client/lib/approval-card";
import { approvalDoingLine } from "../../src/features/activity/logic";
import { approvalWrites } from "../../src/features/approvals/logic";
import { approval, translator } from "./fixtures";

const read = (path: string) => readFileSync(join(import.meta.dir, "../../src/features", path), "utf8");
/** The source between two of its own lines, both of which must be there. */
const between = (source: string, from: string, to: string) => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  expect({ from, found: start >= 0 }).toEqual({ from, found: true });
  expect({ to, found: end > start }).toEqual({ to, found: true });
  return source.slice(start, end);
};
/** A function's source, up to the next one at the file's top level. */
const fn = (source: string, name: string) => {
  const start = source.indexOf(`function ${name}(`);
  expect({ name, found: start >= 0 }).toEqual({ name, found: true });
  const end = source.indexOf("\nfunction ", start + 1);
  return source.slice(start, end < 0 ? undefined : end);
};

describe("the phone's request, read in the order it is decided (ADR 0273)", () => {
  test("what a request will write: a description, a message a connector sends with its subject, nothing for a merge", () => {
    const pull = approval({
      id: "d",
      tool: "github_update_pull_request",
      connector: "github",
      params: { owner: "acme", repo: "loja", pull_number: 128, body: "## Build\n\n- Ready" },
    });
    expect(approvalWrites(pull)).toEqual({ kind: "description", text: "## Build\n\n- Ready" });
    const letter = approval({
      id: "l",
      tool: "gmail_send_email",
      connector: "gmail",
      params: { to: "ana@acme.com", subject: "Proposal", body: "Hi Ana" },
    });
    expect(approvalWrites(letter)).toEqual({ kind: "message", text: "**Proposal**\n\nHi Ana" });
    const merge = approval({ id: "m", connector: "github", params: { owner: "acme", repo: "loja", pull_number: 42 } });
    expect(approvalWrites(merge)).toBeNull();
  });

  test("Atividade says what the agent wants to do: its name on line 1, the action under it, the sentence read aloud", async () => {
    const pt = await translator("pt-BR");
    expect(approvalDoingLine(pt, "Ada", "atualizar a descrição do PR #128", "pt-BR")).toEqual({
      title: "Ada",
      action: "Quer atualizar a descrição do PR #128",
      whole: "Ada quer atualizar a descrição do PR #128",
    });
    const en = await translator("en");
    expect(approvalDoingLine(en, "Ada", "merge PR #42", "en")).toEqual({
      title: "Ada",
      action: "Wants to merge PR #42",
      whole: "Ada wants to merge PR #42",
    });
    // A row shows when it was asked, never the time left, an approval or any other request.
    const row = fn(read("activity/ActivityScreen.tsx"), "WaitingRow");
    expect(row).not.toContain("timeLeft(");
    expect(row).toContain("time={when.short(asked)}");
    expect(row).toContain('card.kind === "approval" ? (request?.createdAt ?? n.createdAt) : n.updatedAt');
    expect(row).toContain("approvalDoingLine(t, name, approvalDoing(t, request, i18n.language), i18n.language)");
  });

  test("the card: no kind line, the head, why in three lines, warning, the text it writes, the whole request a push away, no fuse", () => {
    const cards = read("chat/cards.tsx");
    const ask = fn(cards, "ApprovalAsk");
    expect(cards).not.toContain("ExpiryLine");
    // Its title says what it asks: no kind line over it.
    expect(ask).toMatch(/\n\s+headless\n/);
    // The service's mark at the text's size, on the line of where it acts, and only for a connector.
    expect(ask).toContain("mark: where.marked ? <ApprovalMark approval={a} size={WHERE_MARK} bare /> : null,");
    expect(ask).toContain("where: where.card,");
    expect(ask).toContain("const where = useApprovalWhere(a, title);");
    expect(ask).toContain('lead={decided ? "" : (approvalWords(a) ?? "")}');
    expect(ask).toContain("notice={<ApprovalWarningLine approval={a} />}");
    expect(ask).toContain("<ApprovalChangePreview change={change} />");
    // "See the whole request" pushes the request's screen: nothing opens inside the conversation.
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the component's own template, read as source text
    expect(ask).toContain('see={{ label: t("approval.seeRequest"), onPress: () => router.push(`/approval/${a.id}`) }}');
    expect(ask).not.toContain("approval.seeDetails");
    expect(ask).not.toContain("kindNote");
    const asks = read("chat/asks.tsx");
    const card = fn(asks, "AskCard");
    expect(card).toContain('<Text variant="small" tone="ink2" numberOfLines={3}>');
    expect(card).toContain("{see ? (");
    expect(card.indexOf("{heading ? (")).toBeLessThan(card.indexOf("{lead ? ("));
    expect(card.indexOf("{notice && !ended ? notice : null}")).toBeLessThan(card.indexOf("{preview && !open ? ("));
    expect(card.indexOf("{see ? (")).toBeLessThan(card.indexOf("{answer && folded ? ("));
    // The text is the app's markdown at the card's size, never the conversation's.
    expect(read("approvals/parts.tsx")).toContain("<MessageText body={change.text} card selectable={false} />");
    expect(read("chat/MessageText.tsx")).toContain('const variant = card ? "small" : small ? "footnote" : "body";');
  });

  test("the screen: who and where, the title, the target and its warning, the why whole; no sky, no facts, no fuse", () => {
    const sheet = read("approvals/ApprovalSheet.tsx");
    for (const gone of ["OpenItemHead", "FactStrip", "ExpiryLine", "ApprovalUndoChip", "approvals.review.grants"])
      expect([gone, sheet.includes(gone)]).toEqual([gone, false]);
    const top = fn(sheet, "RequestTop");
    expect(top).toContain("<AgentFace agentId={a.agentId} size={20} live={false} />");
    expect(top).toContain("approvalHeadline(t, a, i18n.language)");
    expect(top).toContain("<ApprovalMark approval={a} size={16} bare />");
    expect(top).toContain("<ApprovalWarningLine approval={a} large />");
    expect(top.indexOf("<ApprovalWarningLine")).toBeLessThan(top.indexOf("{said}"));
    // A long text is cut and pushed whole; the details are a push too.
    expect(sheet).toContain("const TEXT_CAP = 12 * 24;");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the component's own template, read as source text
    expect(sheet).toContain("router.push(`/approval-text/${a.id}`)");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the component's own template, read as source text
    expect(sheet).toContain("router.push(`/approval-details/${a.id}`)");
    // The dock is the two buttons alone: no sentence over them.
    const decision = between(sheet, "if (!refusing)", "body = refusing ? (");
    expect(decision).not.toContain("approvals.clickNoteAhead");
    for (const route of ["approval-details", "approval-text"])
      expect(existsSync(join(import.meta.dir, `../../app/(app)/(main,sheet)/${route}/[id].tsx`))).toBe(true);
  });

  test("Request details: the values with the exact call, where it came from, who decides, until when, then the steps", () => {
    const details = read("approvals/RequestScreens.tsx");
    expect(details).toContain('t("mobile.approval.details.does", { name })');
    expect(details).toContain('t("mobile.approval.details.exact", { call })');
    expect(details).toContain('t("approval.validUntil", { when: upcomingAt(t, i18n.language, a.expiresAt) })');
    expect(details).toContain("<ApprovalTrail approval={a} color={agentLook(agent).color} />");
    expect(details.indexOf('t("mobile.approval.details.from")')).toBeLessThan(details.indexOf("<ApprovalTrail"));
    const trail = between(read("chat/ToolCalls.tsx"), "export function ApprovalTrail(", "/** A call's row:");
    expect(trail).toContain("const around = stepsAround(run.data.steps, a);");
  });

  test("a secret's card says only what the person needs: what, where they know it, the field, one Vault line", () => {
    const card = read("chat/SecretCard.tsx");
    // What it is on the card's head, in words; where only when it's a place the person knows; never how it travels. No
    // icon on a tile inside the card.
    expect(card).toContain("heading={{ title: label, where: where || null }}");
    for (const gone of ["SiteIcon", "IconTile"]) expect([gone, card.includes(gone)]).toEqual([gone, false]);
    expect(card).toContain('r.username ? t("secret.accountShort", { username: r.username }) : null');
    for (const gone of ["secretWhere", "secret.private", "mobile.vault.card.codeNote", "ExpiryLine", "ToggleSwitch"])
      expect([gone, card.includes(gone)]).toEqual([gone, false]);
    // The Vault in one line naming the agent that asked, its box on the words' first line, nothing to choose.
    expect(card).toContain('t("vault.card.saveFor", { agent: agentName })');
    expect(card).toContain('<LineIcon variant="footnote" size={18} mark>');
    for (const gone of ["vault.card.change", "AgentPickSheet", "Segmented", "setScope", "setUsername"])
      expect([gone, card.includes(gone)]).toEqual([gone, false]);
    // Send beside Decline, each its own width.
    const foot = card.slice(card.indexOf("<View style={styles.acts}>"));
    expect(foot.indexOf('label={t("secret.send")}')).toBeLessThan(foot.indexOf('label={t("secret.decline")}'));
    expect(foot.slice(0, foot.indexOf("</View>"))).not.toContain(" wide");
  });

  test("the phases the web and the phone read a request by live in the client, one word each", () => {
    expect(approvalPhase(approval({ id: "p" }))).toBe("waiting");
    const now = Date.now();
    const refused = approval({ id: "r", status: "refused", decidedAt: new Date(now).toISOString() });
    expect(approvalPhase(refused, now)).toBe("refused");
    const ran = approval({ id: "a", status: "approved", decidedAt: new Date(now).toISOString(), executedAt: "x" });
    expect(PHASE_STATUS[approvalPhase(ran, now) as Exclude<ReturnType<typeof approvalPhase>, "waiting">]).toBe(
      "approved",
    );
  });
});
