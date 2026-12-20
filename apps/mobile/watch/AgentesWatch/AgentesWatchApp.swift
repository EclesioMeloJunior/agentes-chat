import SwiftUI
import WatchKit
import WidgetKit

/// agentes.chat on the Apple Watch (ADR 0279): the agents at work and what waits on you, on the wrist. It talks to the
/// server on its own with the session the iPhone hands it, and its complications draw the last snapshot.
@main
struct AgentesWatchApp: App {
  @WKApplicationDelegateAdaptor(AppDelegate.self) private var delegate
  @State private var store = WatchStore()
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      RootView()
        .environment(store)
        .onChange(of: phase) { _, now in
          if now == .active { store.startPolling() } else { store.stopPolling() }
        }
        .onAppear { store.startPolling() }
    }
  }
}

/// Starts the link to the iPhone at launch and keeps the complications fresh in the background.
final class AppDelegate: NSObject, WKApplicationDelegate {
  static let refreshEvery: TimeInterval = 15 * 60

  func applicationDidFinishLaunching() {
    PhoneLink.shared.start()
    schedule()
  }

  func schedule() {
    WKApplication.shared().scheduleBackgroundRefresh(
      withPreferredDate: Date().addingTimeInterval(Self.refreshEvery), userInfo: nil
    ) { _ in }
  }

  func handle(_ backgroundTasks: Set<WKRefreshBackgroundTask>) {
    for task in backgroundTasks {
      guard let refresh = task as? WKApplicationRefreshBackgroundTask else {
        task.setTaskCompletedWithSnapshot(false)
        continue
      }
      Task {
        if let session = WatchKeychain.session, let next = try? await WatchAPI(session: session).snapshot() {
          if next != WatchKeychain.snapshot {
            WatchKeychain.snapshot = next
            WidgetCenter.shared.reloadAllTimelines()
          }
        }
        self.schedule()
        refresh.setTaskCompletedWithSnapshot(false)
      }
    }
  }
}

/// Where a tap goes.
enum Route: Hashable {
  case agent(String)
  case request(String)
  case talk(String)
  case talkPicker
  /// A conversation: its workspace and channel.
  case chat(String, String)
  /// Your DM with a person who has none with you yet: their workspace and id.
  case dm(String, String)
}

struct RootView: View {
  @Environment(WatchStore.self) private var store
  @State private var path: [Route] = {
    #if DEBUG
      return Demo.path
    #else
      return []
    #endif
  }()

  private var pairing: Bool {
    #if DEBUG
      if Demo.scene == "pair" { return true }
    #endif
    return store.session == nil && !store.demo
  }

  var body: some View {
    if pairing {
      NavigationStack { PairView() }
    } else {
      NavigationStack(path: $path) {
        NowView()
          .navigationDestination(for: Route.self) { route in
            switch route {
            case .agent(let id): AgentView(agentId: id)
            case .request(let id): RequestView(itemId: id)
            case .talk(let id): TalkView(agentId: id)
            case .talkPicker: TalkPicker()
            case .chat(let org, let channel): ChatView(orgId: org, channelId: channel)
            case .dm(let org, let user): DmOpener(orgId: org, userId: user)
            }
          }
      }
    }
  }
}
