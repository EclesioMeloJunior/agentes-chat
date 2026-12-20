import SwiftUI

/// The app's pages, one under the other (the Digital Crown moves between them): everyone, one at a time and big,
/// workspace by workspace, each saying in a balloon what they are up to (swipe sideways for the next); what waits on
/// you; your conversations; the work under way; and who you can talk to. Each page carries its own backdrop, which the
/// system blends as the pages turn.
struct NowView: View {
  @Environment(WatchStore.self) private var store
  @State private var page = 0

  var body: some View {
    let snapshot = store.snapshot
    TabView(selection: $page) {
      HeroPage()
        .tag(0)
      if !snapshot.waiting.isEmpty {
        ItemsPage(items: snapshot.waiting)
          .navigationTitle(Text("Waiting on you"))
          .tag(1)
      }
      if !snapshot.chats.isEmpty {
        ChatsPage(chats: snapshot.chats)
          .navigationTitle(Text("Chats"))
          .tag(2)
      }
      if !snapshot.working.isEmpty {
        ItemsPage(items: snapshot.working)
          .navigationTitle(Text("Working"))
          .tag(3)
      }
      TeamPage()
        .navigationTitle(Text("Talk to"))
        .tag(4)
    }
    .tabViewStyle(.verticalPage)
    .onAppear {
      #if DEBUG
        if let demo = Demo.page { page = demo }
      #endif
    }
  }
}

/// Someone on the first page: an agent, with what it waits on you for or is doing, if anything; or a person, with what
/// they last wrote you.
struct Standing: Identifiable, Equatable {
  var id: String
  var orgId: String
  var name: String
  var look: AgentLook
  var role: String
  var agent: WatchAgent?
  var item: WatchItem?
  var person: WatchPerson?

  var working: Bool { item?.kind == "working" || (agent?.working ?? false) }

  /// A tap on its balloon: the request it waits on you for, your conversation with the person, or the agent.
  var route: Route {
    if let person { return person.route }
    if let item, item.isRequest { return .request(item.id) }
    return .agent(id)
  }

  /// The sky behind: the agent's color. People are neutral: agents are the ones with color.
  var skyColor: String { person == nil ? look.color : "graphite" }
}

extension WatchPerson {
  /// Your conversation with them: the one there is, or one opened when it's first needed.
  var route: Route { dmId.map { .chat(orgId, $0) } ?? .dm(orgId, id) }
}

extension WatchSnapshot {
  /// Everyone on the first page, workspace by workspace (the one where something waits on you first, then where
  /// someone wrote you, then where agents work): who waits on you, who wrote you, who is at work, then the rest of the
  /// team and the people around.
  var standing: [Standing] {
    var ids = orgs.map(\.id)
    for id in now.map(\.orgId) + team.map(\.orgId) + people.map(\.orgId) where !ids.contains(id) { ids.append(id) }
    func rank(_ org: String) -> Int {
      if waiting.contains(where: { $0.orgId == org }) { return 0 }
      if people.contains(where: { $0.orgId == org && $0.unread > 0 }) { return 1 }
      if working.contains(where: { $0.orgId == org }) { return 2 }
      return 3
    }
    let ordered = ids.enumerated().sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }.map(\.element)
    var seen = Set<String>()
    var out: [Standing] = []
    func add(_ item: WatchItem) {
      guard seen.insert(item.agentId).inserted else { return }
      let agent = team.first { $0.id == item.agentId }
      out.append(
        Standing(
          id: item.agentId, orgId: item.orgId, name: item.agentName, look: item.look, role: agent?.role ?? "",
          agent: agent, item: item))
    }
    func add(_ person: WatchPerson) {
      let id = "\(person.orgId):\(person.id)"
      guard seen.insert(id).inserted else { return }
      out.append(
        Standing(
          id: id, orgId: person.orgId, name: person.name, look: AgentLook(color: "graphite", eyes: "round"), role: "",
          person: person))
    }
    for org in ordered {
      waiting.filter { $0.orgId == org }.forEach(add)
      people.filter { $0.orgId == org && $0.unread > 0 }.forEach(add)
      working.filter { $0.orgId == org }.forEach(add)
      for agent in team where agent.orgId == org && seen.insert(agent.id).inserted {
        out.append(
          Standing(
            id: agent.id, orgId: org, name: agent.name, look: agent.look, role: agent.role, agent: agent, item: nil))
      }
      // The people you deal with: here now, or with a conversation with you. Everyone is on the last page.
      people.filter { $0.orgId == org && ($0.presence != "offline" || $0.lastAt != nil) }.forEach(add)
    }
    return out
  }
}

/// The first page: one at a time, big (an agent in its aura while at work), saying in a balloon what it waits on you for
/// or is doing, or what a person last wrote you; the neighbors wait small at the sides, and a swipe brings the next one
/// to the middle. Under the face, its name and, with several workspaces, which one it is in; crossing into another
/// workspace taps a little stronger. The sky takes the color of the agent in the middle (a person's is neutral), and
/// the microphone talks to it.
private struct HeroPage: View {
  @Environment(WatchStore.self) private var store
  @State private var mark: StageMark?
  @State private var focus: String? = {
    #if DEBUG
      return Demo.focus
    #else
      return nil
    #endif
  }()

  var body: some View {
    let snapshot = store.snapshot
    let all = snapshot.standing
    let current = all.first { $0.id == focus } ?? all.first
    VStack(spacing: 2) {
      if let current {
        // The balloon's room stays the same whatever it says, so the faces keep their size from one to the next.
        ZStack(alignment: .bottom) {
          // It springs out of the face under it; the one it replaces shrinks back into its point.
          Balloon(standing: current)
            .id(current.id)
            .transition(
              .asymmetric(
                insertion: .scale(scale: 0.55, anchor: .bottom).combined(with: .opacity).combined(
                  with: .offset(y: 6)),
                removal: .scale(scale: 0.72, anchor: .bottom).combined(with: .opacity)))
        }
        .frame(maxWidth: .infinity)
        .frame(height: Balloon.room, alignment: .bottom)
        .padding(.horizontal, Brand.edge)
        FaceStrip(all: all, current: current.id, focus: $focus, mark: $mark)
        if store.reachable {
          NameLine(standing: current, org: snapshot.manyOrgs ? snapshot.org(current.orgId) : nil)
            .padding(.horizontal, Brand.edge)
        } else {
          Text("Can't reach the server")
            .font(Brand.small)
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .padding(.horizontal, Brand.edge)
        }
      } else {
        Spacer(minLength: 0)
        Text("No agents yet")
          .font(Brand.name)
          .foregroundStyle(.white)
        if !store.reachable {
          Text("Can't reach the server")
            .font(Brand.small)
            .foregroundStyle(.secondary)
        }
        Spacer(minLength: 0)
      }
    }
    // The page's bottom margin is empty room on a watch: the face grows into it.
    .padding(.bottom, 8)
    .ignoresSafeArea(.container, edges: .bottom)
    .animation(.spring(response: 0.38, dampingFraction: 0.66), value: current?.id)
    // A tap for each one that comes to the middle; a stronger one into another workspace.
    .sensoryFeedback(trigger: current.map { [$0.orgId, $0.id] }) { old, new in
      guard let new else { return nil }
      return old?.first == new.first ? .selection : .start
    }
    .containerBackground(for: .tabView) {
      HeroSky(standing: current, mark: mark)
    }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
        if let person = current?.person {
          NavigationLink(value: person.route) {
            Image(systemName: "mic.fill")
          }
          .accessibilityLabel(Text("Message \(person.name)"))
        } else if let agent = current?.agent {
          NavigationLink(value: Route.talk(agent.id)) {
            Image(systemName: "mic.fill")
          }
          .accessibilityLabel(Text("Talk to \(agent.name)"))
        } else {
          NavigationLink(value: Route.talkPicker) {
            Image(systemName: "mic.fill")
          }
          .accessibilityLabel(Text("Talk to an agent"))
        }
      }
    }
  }
}

/// Under the face in the middle: its name, and with several workspaces the one it is in (its mark and name), which
/// gives way first when the line is short.
private struct NameLine: View {
  var standing: Standing
  var org: WatchOrg?

  var body: some View {
    HStack(spacing: 6) {
      Text(standing.name)
        .font(Brand.name)
        .foregroundStyle(.white)
        .lineLimit(1)
        .layoutPriority(1)
      if let org {
        WorkspaceLabel(org: org, size: 13)
          .font(Brand.small)
          .foregroundStyle(.secondary)
          .transition(.opacity)
          .id(org.id)
      }
    }
    .contentTransition(.opacity)
  }
}

/// Where the face in the middle of the first page is (global points) and how big: the light behind it is drawn there.
struct StageMark: Equatable {
  var center: CGPoint
  var side: CGFloat
}

/// The first page's backdrop: the sky in the color of the agent in the middle (neutral behind a person), poured in
/// pixel by pixel as you swipe, with a pixel light behind them and stars; on the display's edge, the agent's aura while
/// at work, or a warm light while it waits on you.
private struct HeroSky: View {
  var standing: Standing?
  var mark: StageMark?

  var body: some View {
    let color = standing?.skyColor ?? "sky"
    let waits = standing?.item?.isRequest ?? false
    let works = !waits && (standing?.working ?? false)
    ZStack {
      StageSky(color: color, halo: mark?.center, radius: mark?.side ?? 60)
      if let standing, waits || works {
        EdgeAura(color: color, phase: AgentEngine.seed(standing.id), running: works)
          .id(standing.id)
          .transition(.opacity)
      }
    }
    .animation(.easeInOut(duration: 0.4), value: standing?.id)
  }
}

/// What the one in the middle says: what an agent waits on you for (and where), what it is doing (and for how long), or
/// that it is free; what a person last wrote you, their status, or where they are. A tap opens the request, the
/// conversation, or the agent.
private struct Balloon: View {
  var standing: Standing

  /// The height kept for it: two lines of words, the line under them and the point.
  static let room: CGFloat = 74

  var body: some View {
    NavigationLink(value: standing.route) {
      VStack(spacing: -1) {
        VStack(alignment: .leading, spacing: 3) {
          words
            .font(Brand.line)
            .foregroundStyle(.white)
            .lineLimit(2)
            .fixedSize(horizontal: false, vertical: true)
          if let person = standing.person {
            if person.line != nil || person.unread > 0 || person.status != nil {
              Text(presenceWords(person.presence))
                .font(Brand.small)
                .foregroundStyle(PresenceBadge.color(person.presence).color)
                .lineLimit(1)
            }
          } else if let item = standing.item {
            ItemState(item: item)
          } else if !standing.role.isEmpty {
            Text(standing.role)
              .font(Brand.small)
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Palette.card))
        BalloonTail()
          .fill(Palette.card)
          .frame(width: 14, height: 7)
      }
    }
    .buttonStyle(.plain)
  }

  private var words: Text {
    if let person = standing.person {
      if let line = person.line { return Text(line) }
      if person.unread > 0 { return Text("New message") }
      if let status = person.status { return Text(status) }
      return Text(presenceWords(person.presence))
    }
    if let item = standing.item {
      return Text(item.approval?.title ?? item.line)
    }
    if let line = standing.agent?.line, !line.isEmpty { return Text(line) }
    return Text("Free right now")
  }
}

/// The balloon's point, toward the face under it.
private struct BalloonTail: Shape {
  func path(in rect: CGRect) -> Path {
    var p = Path()
    p.move(to: CGPoint(x: rect.minX, y: rect.minY))
    p.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
    p.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
    p.closeSubpath()
    return p
  }
}

/// Where a swipe of the strip comes to rest: always a whole cell from the start, so the face that lands is exactly in
/// the middle (the strip's ends are room inside its content, laid out exactly, so offset 0 is the first face there).
private struct CellSnap: ScrollTargetBehavior {
  var cell: CGFloat

  func updateTarget(_ target: inout ScrollTarget, context: TargetContext) {
    guard cell > 0 else { return }
    let last = max(0, context.contentSize.width - context.containerSize.width)
    let x = (target.rect.minX / cell).rounded() * cell
    target.rect.origin.x = min(max(0, x), last)
  }
}

/// The faces side by side, the one in the middle as big as the room under the balloon allows and the others half its
/// size toward the edges; a swipe comes to rest with one exactly in the middle, a tap on a side one brings it there, and
/// a tap on the middle one opens it. An agent has no ring round it: the aura of the one in the middle is on the
/// display's edge. A person is their photo or initial, with their presence at the corner.
private struct FaceStrip: View {
  @Environment(WatchStore.self) private var store
  @Environment(\.accessibilityReduceMotion) private var reduced
  var all: [Standing]
  var current: String
  @Binding var focus: String?
  @Binding var mark: StageMark?
  /// The one that just came to the middle, smiling for a moment.
  @State private var greeted: String?

  var body: some View {
    let middle = all.firstIndex { $0.id == current } ?? 0
    // While the strip passes over its ends there is no face under the middle: the one there stays.
    let settled = Binding<String?>(get: { focus }, set: { if let id = $0 { focus = id } })
    GeometryReader { geo in
      let cell = (geo.size.width * 0.4).rounded()
      let room = (geo.size.width - cell) / 2
      let side = max(36, min(geo.size.height - 2, geo.size.width * 0.46, 96).rounded())
      ScrollViewReader { reader in
        ScrollView(.horizontal) {
          // Not lazy: a lazy stack guesses where faces it hasn't drawn are, and the strip's ends aren't a face wide, so
          // it brought the one asked for near the middle, not to it. Faces away from the middle stand still instead.
          HStack(spacing: 0) {
            Color.clear.frame(width: room, height: 1)
            ForEach(Array(all.enumerated()), id: \.element.id) { index, standing in
              // The ones beside it look at the one in the middle.
              face(
                standing, side: side, lean: index < middle ? 0.7 : index > middle ? -0.7 : nil,
                live: abs(index - middle) <= 2)
                .frame(width: cell, height: geo.size.height)
                .visualEffect { content, proxy in
                  let frame = proxy.frame(in: .scrollView(axis: .horizontal))
                  let width = proxy.bounds(of: .scrollView(axis: .horizontal))?.width ?? frame.width * 3
                  let away = min(1, abs(frame.midX - width / 2) / max(frame.width, 1))
                  return content.scaleEffect(1 - 0.5 * away).opacity(1 - 0.5 * away)
                }
                .id(standing.id)
            }
            Color.clear.frame(width: room, height: 1)
          }
          .scrollTargetLayout()
        }
        .scrollTargetBehavior(CellSnap(cell: cell))
        .scrollPosition(id: settled, anchor: .center)
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
        .onAppear {
          let frame = geo.frame(in: .global)
          mark = StageMark(center: CGPoint(x: frame.midX, y: frame.midY), side: side)
          // A position bound before the strip is laid out isn't scrolled to: bring the one in the middle there once
          // it is, and again when the order changes.
          Task { @MainActor in center(reader) }
        }
        .onChange(of: all.map(\.id)) { _, _ in center(reader) }
        .onChange(of: geo.frame(in: .global)) { _, frame in
          mark = StageMark(center: CGPoint(x: frame.midX, y: frame.midY), side: side)
        }
      }
    }
    .onChange(of: current) { _, id in
      greeted = id
      Task {
        try? await Task.sleep(for: .seconds(1.3))
        if greeted == id { greeted = nil }
      }
    }
  }

  private func center(_ reader: ScrollViewProxy) {
    if let focus { reader.scrollTo(focus, anchor: .center) }
  }

  @ViewBuilder
  private func face(_ standing: Standing, side: CGFloat, lean: Double?, live: Bool) -> some View {
    let drawn = Group {
      if let person = standing.person {
        // A person's tile is as big as an agent's body, not its whole drawing.
        PersonFace(name: person.name, photo: person.photo, size: (side * 0.76).rounded(), presence: person.presence)
      } else {
        let mode: FaceMode =
          standing.id == greeted ? .glad : standing.working ? .run : standing.item != nil ? .think : .idle
        AgentFaceView(
          look: standing.look, size: side, mode: mode, live: live, seed: AgentEngine.seed(standing.id),
          formingSince: store.formingSince("hero:\(standing.id)"), lean: lean
        )
      }
    }
    // The one arriving in the middle gives a little hop.
    .keyframeAnimator(initialValue: 0.0, trigger: current) { content, hop in
      content.offset(y: standing.id == current && !reduced ? hop : 0)
    } keyframes: { _ in
      KeyframeTrack {
        CubicKeyframe(-10, duration: 0.17)
        SpringKeyframe(0, duration: 0.45, spring: .bouncy)
      }
    }
    if standing.id == current {
      NavigationLink(value: standing.person?.route ?? Route.agent(standing.id)) { drawn }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(standing.name))
    } else {
      Button {
        withAnimation(.snappy) { focus = standing.id }
      } label: {
        drawn
      }
      .buttonStyle(.plain)
      .accessibilityLabel(Text(standing.name))
    }
  }
}

/// The words a request waiting on you leads with ("Iris pede aprovação").
func askWords(_ item: WatchItem) -> LocalizedStringKey {
  switch item.kind {
  case "approval": return "\(item.agentName) asks for approval"
  case "question": return "\(item.agentName) asks you something"
  default: return "\(item.agentName) needs a secret"
  }
}

/// A page of requests or works, newest first.
private struct ItemsPage: View {
  var items: [WatchItem]

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        ForEach(items) { item in
          NavigationLink(value: item.isRequest ? Route.request(item.id) : Route.agent(item.agentId)) {
            ItemRow(item: item)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, Brand.edge)
    }
    .containerBackground(for: .tabView) {
      PixelSky(tones: Palette.glow(items.first?.look.color ?? "sky"), reach: 0.38)
    }
  }
}

/// One request or work, laid out like a notification: the agent's face (in its aura while at work) and name on top,
/// its line under them across the whole card, and what it waits for or how long it has been going, and where.
struct ItemRow: View {
  @Environment(WatchStore.self) private var store
  var item: WatchItem

  var body: some View {
    let seed = AgentEngine.seed(item.agentId)
    let working = item.kind == "working"
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        AgentFaceView(look: item.look, size: 28, mode: working ? .run : .idle, framed: true, live: working, seed: seed)
          .aura(working, color: item.look.color, side: 28, phase: seed)
        Text(item.agentName)
          .font(Brand.name)
          .lineLimit(1)
          .layoutPriority(1)
        if store.snapshot.manyOrgs, let org = store.snapshot.org(item.orgId) {
          Spacer(minLength: 0)
          WorkspaceMark(org: org, size: 14)
        }
      }
      Text(item.line)
        .font(Brand.line)
        .foregroundStyle(.white.opacity(0.86))
        .lineLimit(3)
        .fixedSize(horizontal: false, vertical: true)
      ItemState(item: item)
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.card))
    .accessibilityElement(children: .combine)
  }
}

/// Under a row: what a request waits for, how long a work has been going (a live timer), when a paused one comes back;
/// and where.
struct ItemState: View {
  var item: WatchItem

  var body: some View {
    HStack(spacing: 4) {
      Group {
        switch item.kind {
        case "approval":
          Text("Approve?").foregroundStyle(Palette.waiting)
        case "question":
          Text("Answer?").foregroundStyle(Palette.waiting)
        case "secret":
          Text("Needs a secret").foregroundStyle(Palette.waiting)
        case "paused":
          if let back = item.resumesAt {
            Text("Back at \(Text(Date(timeIntervalSince1970: back / 1000), style: .time))")
              .foregroundStyle(.secondary)
          } else {
            Text("Paused").foregroundStyle(.secondary)
          }
        default:
          Text(timerInterval: item.sinceDate...Date.distantFuture, countsDown: false)
            .monospacedDigit()
            .foregroundStyle(Color(white: 0.8))
        }
      }
      // What it waits for stays whole; where it is gives way.
      .lineLimit(1)
      .fixedSize()
      Text("·").foregroundStyle(.tertiary)
      Text(item.where)
        .foregroundStyle(.tertiary)
        .lineLimit(1)
    }
    .font(Brand.small)
  }
}

/// Your conversations, unread first: each laid out like a notification, who or where on top and the last message
/// under it.
private struct ChatsPage: View {
  var chats: [WatchChat]

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        ForEach(chats) { chat in
          NavigationLink(value: Route.chat(chat.orgId, chat.id)) {
            ChatRow(chat: chat)
          }
          .buttonStyle(.plain)
        }
      }
      .padding(.horizontal, Brand.edge)
    }
    .containerBackground(for: .tabView) {
      PixelSky(tones: Palette.night, reach: 0.38)
    }
  }
}

/// "Unread": a dot and the count in the conversation's light, never a pill.
let unreadTone = RGB(hex: "#5aa8ff")

/// One conversation: its face (the person, the agent, or the channel's sign) and name, then whether it has unread
/// messages or when it last spoke; its last message across the card; and its workspace when there are several.
struct ChatRow: View {
  @Environment(WatchStore.self) private var store
  var chat: WatchChat

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 8) {
        ChatFace(chat: chat, size: 28)
        Text(chat.name)
          .font(Brand.name)
          .lineLimit(1)
        Spacer(minLength: 4)
        if chat.fresh {
          HStack(spacing: 4) {
            Text("\(chat.unread)")
              .monospacedDigit()
            Circle().frame(width: 7, height: 7)
          }
          .font(Brand.small.weight(.semibold))
          .foregroundStyle(unreadTone.color)
        } else if let at = chat.last?.at {
          Text(Date(timeIntervalSince1970: at / 1000), format: .dateTime.hour().minute())
            .font(Brand.small)
            .foregroundStyle(.tertiary)
        }
      }
      if let last = chat.last {
        lastLine(last)
          .font(Brand.line)
          .foregroundStyle(chat.fresh ? .white : .white.opacity(0.7))
          .lineLimit(2)
          .fixedSize(horizontal: false, vertical: true)
      }
      if store.snapshot.manyOrgs, let org = store.snapshot.org(chat.orgId) {
        WorkspaceLabel(org: org, size: 12)
          .font(Brand.small)
          .foregroundStyle(.tertiary)
      }
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Palette.card))
    .accessibilityElement(children: .combine)
  }

  /// "Você: …" for your own; in a channel, who wrote it first.
  private func lastLine(_ last: WatchChat.Last) -> Text {
    let words = last.text.isEmpty ? Text(mediaWords(last.media)) : Text(last.text)
    if last.mine { return Text("You: \(words)") }
    if chat.kind == "channel", !last.author.isEmpty {
      return Text("\(Text(last.author).foregroundStyle(.white.opacity(0.9))): \(words)")
    }
    return words
  }
}

/// A message with no words: what it is.
func mediaWords(_ media: String?) -> LocalizedStringKey {
  switch media {
  case "gif": return "GIF"
  case "sticker": return "Sticker"
  case "voice": return "Voice message"
  default: return "Message"
  }
}

/// A conversation's face: the person's photo or initial, the agent's face on its tile, or a channel's sign.
struct ChatFace: View {
  var chat: WatchChat
  var size: CGFloat

  var body: some View {
    if let with = chat.with, with.type == "agent" {
      AgentFaceView(
        look: with.look ?? .sky, size: size, framed: true, live: false, seed: AgentEngine.seed(with.id))
    } else if let with = chat.with {
      PersonFace(name: chat.name, photo: with.photo, size: size)
    } else {
      ChannelSign(size: size)
    }
  }
}

/// A channel: its sign on a neutral tile, the people's tile shape.
struct ChannelSign: View {
  var size: CGFloat

  var body: some View {
    RoundedRectangle(cornerRadius: size * 0.3, style: .continuous)
      .fill(Color(white: 0.22))
      .overlay {
        Text(verbatim: "#")
          .font(.system(size: size * 0.5, weight: .semibold))
          .foregroundStyle(Color(white: 0.85))
      }
      .frame(width: size, height: size)
      .accessibilityHidden(true)
  }
}

/// Who you can talk to, workspace by workspace (named when there are several): the agents, in their auras while at
/// work, then the people, with their presence.
private struct TeamPage: View {
  @Environment(WatchStore.self) private var store

  var body: some View {
    let snapshot = store.snapshot
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        ForEach(snapshot.orgs.isEmpty ? [WatchOrg(id: "", name: "")] : snapshot.orgs, id: \.id) { org in
          let team = snapshot.team.filter { org.id.isEmpty || $0.orgId == org.id }
          let people = snapshot.people.filter { org.id.isEmpty || $0.orgId == org.id }
          if snapshot.manyOrgs, !team.isEmpty || !people.isEmpty {
            WorkspaceLabel(org: org, size: 14)
              .font(Brand.small.weight(.semibold))
              .foregroundStyle(.secondary)
          }
          TeamGrid(team: team, people: people, alone: !snapshot.manyOrgs)
        }
      }
      .padding(.horizontal, Brand.edge)
    }
    .containerBackground(for: .tabView) {
      PixelSky(tones: Palette.night, reach: 0.4)
    }
  }
}

struct TeamGrid: View {
  var team: [WatchAgent]
  var people: [WatchPerson] = []
  /// The only workspace: when it has no one, say so.
  var alone = true

  var body: some View {
    if team.isEmpty && people.isEmpty {
      if alone {
        Text("No agents to talk to yet")
          .font(Brand.line)
          .foregroundStyle(.secondary)
          .multilineTextAlignment(.center)
          .frame(maxWidth: .infinity)
          .padding(.top, 24)
      }
    } else {
      LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
        ForEach(team) { agent in
          NavigationLink(value: Route.talk(agent.id)) {
            VStack(spacing: 4) {
              AgentFaceView(look: agent.look, size: 46, framed: true, live: agent.working, seed: AgentEngine.seed(agent.id))
                .aura(agent.working, color: agent.look.color, side: 46, phase: AgentEngine.seed(agent.id))
              Text(agent.name)
                .font(Brand.small)
                .lineLimit(1)
                .foregroundStyle(.white)
            }
          }
          .buttonStyle(.plain)
          .accessibilityLabel(Text("Talk to \(agent.name)"))
        }
        ForEach(people) { person in
          NavigationLink(value: person.route) {
            VStack(spacing: 4) {
              PersonFace(name: person.name, photo: person.photo, size: 46, presence: person.presence)
              Text(person.name)
                .font(Brand.small)
                .lineLimit(1)
                .foregroundStyle(.white)
            }
          }
          .buttonStyle(.plain)
          .accessibilityLabel(Text("Message \(person.name)"))
        }
      }
      .padding(.top, 6)
    }
  }
}

/// The agents, from the microphone on the first page: pick who to talk to.
struct TalkPicker: View {
  @Environment(WatchStore.self) private var store

  var body: some View {
    ScrollView {
      TeamGrid(team: store.snapshot.team)
        .padding(.horizontal, Brand.edge)
    }
    .navigationTitle(Text("Talk to"))
    .containerBackground(for: .navigation) {
      PixelSky(tones: Palette.night, reach: 0.4)
    }
  }
}
