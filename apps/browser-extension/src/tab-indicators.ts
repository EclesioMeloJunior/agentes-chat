import { nearestPreset } from "@agenteschat/ui/agent/engine";

type Color = chrome.tabGroups.TabGroup["color"];
type Look = { name: string; color: string; face: number[] };
type Mark = { tabId: number; groupId?: number };
type Owner = Mark & { agentId: string };

const colors: Record<string, Color> = {
  sky: "blue",
  indigo: "purple",
  violet: "purple",
  rose: "pink",
  amber: "orange",
  green: "green",
  teal: "cyan",
  graphite: "grey",
};

// Keep the brand visible without splitting a grapheme or allowing a direction override.
function label(name: string, compact = false) {
  const clean = name
    .replace(/\p{Bidi_Control}/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  if (!clean) return "agentes.chat";
  if (compact && clean.length > 18) {
    const letters = Array.from(new Intl.Segmenter().segment(clean), (part) => part.segment);
    if (letters.length > 18) return `${letters.slice(0, 17).join("")}… - agentes.chat`;
  }
  return `${clean} - agentes.chat`;
}

function available(tab: chrome.tabs.Tab) {
  return !tab.incognito && !tab.pinned && tab.groupId === -1 && (tab.splitViewId ?? -1) === -1;
}

/** A group is only a visual aid. The list of grants in Tabs is the only source of access. */
export class TabIndicators {
  private owners = new Map<number, Owner>();
  private pending = Promise.resolve();

  constructor(private readonly browser = chrome) {}

  // Serialize overlapping shares and releases, including a takeover while a group is being created.
  private run(change: () => Promise<void>) {
    this.pending = this.pending.then(change).catch(() => {});
    return this.pending;
  }

  private save() {
    const tabIndicators = [...this.owners.values()].map(({ tabId, groupId }) => ({ tabId, groupId }));
    return this.browser.storage.session.set({ tabIndicators });
  }

  async restore() {
    // A restarted worker has no live tab grants. Tab and group IDs are valid only in this browser session.
    const { tabIndicators } = await this.browser.storage.session.get<{ tabIndicators?: Mark[] }>("tabIndicators");
    if (!tabIndicators?.length) return;
    await Promise.allSettled(tabIndicators.map((mark) => this.reset(mark)));
    await this.save();
  }

  private async ungroup({ tabId, groupId }: Mark) {
    // The person may already have moved this tab to a different group.
    const { tabs } = this.browser;
    if (groupId !== undefined && (await tabs.get(tabId)).groupId === groupId) await tabs.ungroup(tabId);
  }

  private async reset(mark: Mark) {
    const { action, i18n } = this.browser;
    const { tabId } = mark;
    await Promise.allSettled([
      action.setTitle({ tabId, title: i18n.getMessage("open") }),
      action.setIcon({ tabId, path: { 16: "icon-16.png", 32: "icon-32.png", 48: "icon-48.png" } }),
      this.ungroup(mark),
    ]);
  }

  clear(tabId: number) {
    return this.run(async () => {
      const owner = this.owners.get(tabId);
      if (!owner) return;
      this.owners.delete(tabId);
      await this.reset(owner);
      await this.save();
    });
  }

  private async group(owner: Owner, look: Look) {
    const { tabs, tabGroups } = this.browser;
    if (!tabGroups?.update || !tabs.group || !tabs.ungroup) return;
    const { tabId, agentId } = owner;
    const tab = await tabs.get(tabId);
    if (!available(tab)) return;
    const title = label(look.name, true);
    const color = colors[nearestPreset(look.color)] ?? "blue";
    // Never search the person's groups by name. Reuse only a live member's own group in this window.
    let target: number | undefined;
    for (const other of this.owners.values()) {
      if (other.agentId !== agentId || other.groupId === undefined) continue;
      const member = await tabs.get(other.tabId).catch(() => undefined);
      if (member?.windowId !== tab.windowId || member.groupId !== other.groupId) continue;
      const group = await tabGroups.get(other.groupId).catch(() => undefined);
      if (!group || group.shared || group.windowId !== tab.windowId || group.title !== title || group.color !== color)
        continue;
      target = group.id;
      break;
    }
    // The person can pin or move this tab while the group lookup is in flight.
    const latest = await tabs.get(tabId);
    if (!available(latest) || latest.windowId !== tab.windowId) return;
    if (target !== undefined) {
      owner.groupId = await tabs.group({ tabIds: tabId, groupId: target });
      return;
    }
    const id = await tabs.group({ tabIds: tabId, createProperties: { windowId: tab.windowId } });
    owner.groupId = id;
    try {
      await tabGroups.update(id, { title, color });
    } catch {
      // Some Chromium builds can create a group but cannot label it. Leave no anonymous group behind.
      await this.ungroup(owner);
      delete owner.groupId;
    }
  }

  show(tabId: number, agentId: string, look: Look) {
    return this.run(async () => {
      const { action } = this.browser;
      const existing = this.owners.get(tabId);
      const previous = existing?.agentId === agentId ? existing : undefined;
      if (existing && !previous) await this.reset(existing);
      const owner = previous ?? { tabId, agentId };
      this.owners.set(tabId, owner);
      // The toolbar also identifies pinned tabs, tabs in a personal group and browsers without tab groups.
      await Promise.allSettled([
        action.setTitle({ tabId, title: label(look.name) }),
        look.face.length && typeof ImageData !== "undefined"
          ? action.setIcon({ tabId, imageData: new ImageData(new Uint8ClampedArray(look.face), 48) })
          : undefined,
        // Navigation refreshes the toolbar but respects a group that the person moved or removed.
        previous ? undefined : this.group(owner, look),
      ]);
      if (!previous) await this.save();
    });
  }
}
