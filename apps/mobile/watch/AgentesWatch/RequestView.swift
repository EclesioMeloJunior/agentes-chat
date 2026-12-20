import SwiftUI
import WatchKit

/// A request an agent waits on you for. An approval is decided here: hold to approve (the line round the agent's face
/// fills while you hold, a tap at each end; letting go early undoes it), or refuse. Questions and secrets are answered
/// on the iPhone, where there's room to type and to paste.
struct RequestView: View {
  @Environment(WatchStore.self) private var store
  @Environment(\.dismiss) private var dismiss
  var itemId: String

  /// The request as it was when the screen opened: it stays while it is decided, after it leaves the snapshot.
  @State private var held: WatchItem?
  @State private var decided: Bool?
  @State private var failed = false
  @State private var burstAt: Date?

  var body: some View {
    let item = held ?? store.snapshot.now.first { $0.id == itemId }
    Group {
      if let item {
        ScrollView {
          VStack(alignment: .leading, spacing: 10) {
            Header(item: item, decided: decided)
            if let decided {
              Text(decided ? "Approved" : "Refused")
                .font(Brand.title)
                .foregroundStyle(decided ? .white : .secondary)
                .frame(maxWidth: .infinity)
                .transition(.opacity.combined(with: .scale(scale: 0.9)))
            } else if let approval = item.approval {
              Text(approval.title)
                .font(Brand.title)
                .fixedSize(horizontal: false, vertical: true)
              if !approval.why.isEmpty {
                Text(approval.why)
                  .font(Brand.line)
                  .foregroundStyle(.secondary)
                  .fixedSize(horizontal: false, vertical: true)
              }
              HoldToApprove(color: item.look.color) {
                Task { await settle(item, approve: true) }
              }
              .padding(.top, 4)
              Button(role: .destructive) {
                Task { await settle(item, approve: false) }
              } label: {
                Text("Refuse").frame(maxWidth: .infinity)
              }
              if failed {
                Text("Couldn't decide. Try again.")
                  .font(Brand.small)
                  .foregroundStyle(Palette.waiting)
              }
            } else {
              Text(item.line)
                .font(Brand.body)
                .fixedSize(horizontal: false, vertical: true)
              Label {
                Text(item.kind == "secret" ? "Paste it on your iPhone" : "Answer on your iPhone")
              } icon: {
                Image(systemName: "iphone")
              }
              .font(Brand.line)
              .foregroundStyle(Palette.waiting)
            }
          }
          .padding(.horizontal, Brand.edge)
        }
        .overlay {
          if let burstAt { PixelBurst(color: item.look.color, start: burstAt) }
        }
        .containerBackground(for: .navigation) {
          PixelSky(tones: Palette.glow(item.look.color), reach: 0.5)
        }
        .onAppear {
          if held == nil { held = item }
          #if DEBUG
            // The moment after holding, for the pictures: glad, the pixels mid-burst when the picture is taken.
            if Demo.scene == "approved" {
              decided = true
              burstAt = Date().addingTimeInterval(4.3)
            }
          #endif
        }
      } else {
        VStack(spacing: 8) {
          Image(systemName: "checkmark.circle")
            .font(.system(size: 28))
            .foregroundStyle(.secondary)
          Text("Already decided")
            .font(Brand.name)
        }
      }
    }
    .navigationTitle(Text(item.map { askTitle($0) } ?? ""))
  }

  private func askTitle(_ item: WatchItem) -> LocalizedStringKey {
    switch item.kind {
    case "approval": return "Approval"
    case "question": return "Question"
    default: return "Secret"
    }
  }

  private func settle(_ item: WatchItem, approve: Bool) async {
    failed = false
    let ok = await store.decide(item, approve: approve)
    guard ok else {
      failed = true
      WKInterfaceDevice.current().play(.failure)
      return
    }
    WKInterfaceDevice.current().play(approve ? .success : .directionDown)
    withAnimation(.snappy) { decided = approve }
    if approve { burstAt = Date() }
    try? await Task.sleep(nanoseconds: 1_600_000_000)
    dismiss()
  }
}

/// The agent asking: its face (glad once approved, resting once refused), its name, and where.
private struct Header: View {
  var item: WatchItem
  var decided: Bool?

  var body: some View {
    let mode: FaceMode = decided == true ? .glad : decided == false ? .rest : .think
    HStack(alignment: .top, spacing: 10) {
      AgentFaceView(look: item.look, size: 34, mode: mode, framed: true, seed: AgentEngine.seed(item.agentId))
      VStack(alignment: .leading, spacing: 1) {
        Text(item.agentName)
          .font(Brand.name)
          .lineLimit(1)
        HStack(spacing: 4) {
          Text(item.where)
            .lineLimit(1)
          if let approval = item.approval, approval.expiresAt > 0, decided == nil {
            Text("·").foregroundStyle(.tertiary)
            Text("Until \(Text(Date(timeIntervalSince1970: approval.expiresAt / 1000), style: .time))")
              .lineLimit(1)
              .fixedSize()
          }
        }
        .font(Brand.small)
        .foregroundStyle(.secondary)
      }
    }
  }
}

/// The approve button: hold it. A line in the agent's light fills along it while you hold; a tap when you start, one
/// when it lands. Let go early and it empties again. VoiceOver approves with a double tap (its default action).
struct HoldToApprove: View {
  var color: String
  var duration: Double = 0.9
  var onApprove: () -> Void

  @State private var progress: Double = 0
  @State private var done = false

  var body: some View {
    let fill = Palette.action(color).color
    let light = Palette.tones(color)[4].color
    ZStack(alignment: .leading) {
      RoundedRectangle(cornerRadius: 16, style: .continuous).fill(fill)
      GeometryReader { geo in
        RoundedRectangle(cornerRadius: 16, style: .continuous)
          .fill(light.opacity(0.35))
          .frame(width: geo.size.width * progress)
      }
      HStack(spacing: 6) {
        Image(systemName: done ? "checkmark" : "hand.tap.fill")
          .contentTransition(.symbolEffect(.replace))
        Text(done ? "Approved" : "Hold to approve")
      }
      .font(Brand.name)
      .foregroundStyle(.white)
      .frame(maxWidth: .infinity)
    }
    .frame(height: 48)
    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
    .scaleEffect(progress > 0 && !done ? 0.97 : 1)
    .contentShape(Rectangle())
    .onLongPressGesture(minimumDuration: duration) {
      guard !done else { return }
      done = true
      withAnimation(.snappy(duration: 0.2)) { progress = 1 }
      onApprove()
    } onPressingChanged: { pressing in
      guard !done else { return }
      if pressing {
        WKInterfaceDevice.current().play(.start)
        withAnimation(.linear(duration: duration)) { progress = 1 }
      } else {
        withAnimation(.snappy(duration: 0.25)) { progress = 0 }
      }
    }
    .onAppear {
      #if DEBUG
        // Mid-hold, for the pictures.
        if Demo.scene == "holding" { progress = 0.62 }
      #endif
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Approve"))
    .accessibilityAddTraits(.isButton)
    .accessibilityAction {
      guard !done else { return }
      done = true
      onApprove()
    }
  }
}
