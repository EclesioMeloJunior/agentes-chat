import ExpoModulesCore
import UIKit

/// Files chooses the destination and handles naming conflicts. The cached source stays available to the app.
public class FileExportModule: Module {
  private var active: ExportDelegate?

  public func definition() -> ModuleDefinition {
    Name("FileExport")

    AsyncFunction("save") { (uri: URL, _: String, promise: Promise) in
      guard active == nil, let presenter = appContext?.utilities?.currentViewController(),
        !presenter.isBeingDismissed, presenter.view.window != nil
      else {
        promise.reject("ERR_EXPORT_PICKER", "Cannot present the document picker")
        return
      }
      guard uri.isFileURL, let cache = appContext?.config.cacheDirectory,
        uri.resolvingSymlinksInPath().path.hasPrefix(cache.appendingPathComponent("files").resolvingSymlinksInPath().path + "/"),
        FileManager.default.isReadableFile(atPath: uri.path)
      else {
        promise.reject("ERR_EXPORT_SOURCE", "The attachment is unavailable")
        return
      }
      let picker = UIDocumentPickerViewController(forExporting: [uri], asCopy: true)
      let delegate = ExportDelegate { [weak self] saved in
        self?.active = nil
        promise.resolve(saved)
      }
      active = delegate
      picker.delegate = delegate
      picker.modalPresentationStyle = .pageSheet
      picker.presentationController?.delegate = delegate
      presenter.present(picker, animated: true)
    }.runOnQueue(.main)
  }
}

private final class ExportDelegate: NSObject, UIDocumentPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var completion: ((Bool) -> Void)?

  init(_ completion: @escaping (Bool) -> Void) {
    self.completion = completion
  }

  private func finish(_ saved: Bool) {
    let done = completion
    completion = nil
    done?(saved)
  }

  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    finish(!urls.isEmpty)
  }

  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    finish(false)
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    finish(false)
  }
}
