import SwiftUI

/// One agent: its face, big, with its aura running round the display's edge while at work; what it is doing and for how long; what it waits on you for;
/// and talking to it.
struct AgentView: View {
  @Environment(WatchStore.self) private var store
  var agentId: String

  var body: some View {
    let snapshot = store.snapshot
    let agent = store.agent(agentId)
    let items = snapshot.now.filter { $0.agentId == agentId }
    let work = items.first { !$0.isRequest }
    let request = items.first { $0.isRequest }
    let look = agent?.look ?? work?.look ?? request?.look ?? .sky
    let name = agent?.name ?? work?.agentName ?? request?.agentName ?? ""
    let working = work?.kind == "working" || (agent?.working ?? false)
    let seed = AgentEngine.seed(agentId)
    ScrollView {
      VStack(spacing: 8) {
        AgentFaceView(
          look: look, size: 88, mode: working ? .run : .idle, seed: seed,
          formingSince: store.formingSince("agent:\(agentId)")
        )
        .padding(.top, 4)
        VStack(spacing: 2) {
          Text(name)
            .font(Brand.title)
            .lineLimit(1)
          if let role = agent?.role, !role.isEmpty {
            Text(role)
              .font(Brand.small)
              .foregroundStyle(.secondary)
              .lineLimit(1)
          }
        }
        if let work {
          VStack(spacing: 2) {
            Text(work.line)
              .font(Brand.line)
              .multilineTextAlignment(.center)
              .fixedSize(horizontal: false, vertical: true)
            ItemState(item: work)
          }
        } else if let line = agent?.line, !line.isEmpty {
          Text(line)
            .font(Brand.line)
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
        }
        if let request {
          NavigationLink(value: Route.request(request.id)) {
            Text(askWords(request))
              .font(Brand.line)
              .foregroundStyle(Palette.waiting)
              .multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, alignment: .leading)
              .padding(10)
              .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Palette.card))
          }
          .buttonStyle(.plain)
        }
        if agent != nil {
          NavigationLink(value: Route.talk(agentId)) {
            Label("Talk", systemImage: "mic.fill")
              .foregroundStyle(.white)
              .frame(maxWidth: .infinity)
          }
          .tint(Palette.action(look.color).color)
        }
      }
      .padding(.horizontal, Brand.edge)
    }
    .containerBackground(for: .navigation) {
      ZStack {
        PixelSky(tones: Palette.glow(look.color), reach: 0.55)
        if working { EdgeAura(color: look.color, phase: seed) }
      }
    }
  }
}
