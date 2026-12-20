import ExpoModulesCore
import UIKit

/// In-memory raster cache for static agent avatars: one decoded UIImage per appearance+size key,
/// drawn by a plain UIImageView instead of mounting a Metal CAMetalLayer/Skia Canvas per list row.
final class StaticAvatarCache {
  static let shared = StaticAvatarCache()
  private let cache: NSCache<NSString, UIImage> = {
    let c = NSCache<NSString, UIImage>()
    c.countLimit = 400
    // Cap decoded bitmap memory around 12 MB so the OS never evicts app state under pressure.
    c.totalCostLimit = 12 * 1024 * 1024
    return c
  }()

  func image(forKey key: String) -> UIImage? {
    cache.object(forKey: key as NSString)
  }

  func contains(_ key: String) -> Bool {
    cache.object(forKey: key as NSString) != nil
  }

  @discardableResult
  func store(key: String, data: Data, scale: CGFloat) -> Bool {
    guard let decoded = UIImage(data: data, scale: max(scale, 1.0)) else { return false }
    // Force decode off-screen once so UIImageView blits directly during scroll with zero main-thread decode.
    let prepared = decoded.preparingForDisplay() ?? decoded
    let cost = Int(prepared.size.width * prepared.scale * prepared.size.height * prepared.scale * 4)
    cache.setObject(prepared, forKey: key as NSString, cost: max(cost, 1))
    return true
  }
}

/// Lightweight UIImageView backed by StaticAvatarCache: zero GPU Canvas allocation per chat row.
final class StaticAvatarView: ExpoView {
  private let imageView = UIImageView()
  private var currentKey: String = ""

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    imageView.contentMode = .scaleAspectFill
    imageView.clipsToBounds = true
    addSubview(imageView)
  }

  func setAvatarKey(_ key: String) {
    guard key != currentKey || imageView.image == nil else { return }
    currentKey = key
    imageView.image = StaticAvatarCache.shared.image(forKey: key)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if imageView.frame != bounds {
      imageView.frame = bounds
    }
  }
}

/// Native performance primitives: early TLS/DNS preconnect and cached static avatar views.
public class AppPerfModule: Module {
  public func definition() -> ModuleDefinition {
    Name("AppPerf")

    Function("hasAvatar") { (key: String) -> Bool in
      StaticAvatarCache.shared.contains(key)
    }

    Function("storeAvatar") { (key: String, bytes: Data, scale: Double) -> Bool in
      StaticAvatarCache.shared.store(key: key, data: bytes, scale: CGFloat(scale))
    }

    Function("preconnect") { (urlString: String) in
      AppPerfPreconnect.warm(urlString: urlString)
    }

    View(StaticAvatarView.self) {
      Prop("avatarKey") { (view, key: String) in
        view.setAvatarKey(key)
      }
    }
  }
}

/// Warms DNS, TCP, and TLS 1.3 to the API origin in the background before JS finishes evaluating,
/// so the first boot/me fetch reuses an already-established socket in URLSession's shared pool.
enum AppPerfPreconnect {
  private static let lock = NSLock()
  private static var warmedOrigins = Set<String>()

  static func warm(urlString: String) {
    guard let parsed = URL(string: urlString),
          let scheme = parsed.scheme?.lowercased(),
          scheme == "https" || scheme == "http",
          let host = parsed.host, !host.isEmpty else { return }
    let origin = "\(scheme)://\(host)\(parsed.port.map { ":\($0)" } ?? "")"
    lock.lock()
    let inserted = warmedOrigins.insert(origin).inserted
    lock.unlock()
    guard inserted, let target = URL(string: "\(origin)/health") else { return }

    var request = URLRequest(url: target)
    request.httpMethod = "HEAD"
    request.timeoutInterval = 4
    request.cachePolicy = .reloadIgnoringLocalCacheData
    request.httpShouldHandleCookies = false
    // Fire-and-forget on URLSession's shared connection pool so React Native's fetch reuses the TLS session.
    let task = URLSession.shared.dataTask(with: request) { _, _, _ in }
    task.priority = URLSessionTask.lowPriority
    task.resume()
  }
}

/// Runs at didFinishLaunchingWithOptions — before Hermes loads the JS bundle — to overlap
/// DNS + TCP + TLS handshake with JS bundle startup.
public class AppPerfLifecycleSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    if let url = Bundle.main.object(forInfoDictionaryKey: "AgentesApiUrl") as? String, !url.isEmpty {
      AppPerfPreconnect.warm(urlString: url)
    }
    return true
  }
}
