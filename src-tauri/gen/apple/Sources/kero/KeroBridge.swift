// Native pieces of Kero for iPhone, called from Rust (src-tauri/src/ios_bridge.rs):
// the in-app sign-in sheet, the home-screen widget's shared data, and the date
// a free-account install expires.

import AuthenticationServices
import Foundation
import UIKit
import WidgetKit

/// App Group shared with the widget extension (KeroWidget).
let keroAppGroup = "group.app.kero.mobile"

@_silgen_name("kero_auth_cancelled")
func keroAuthCancelledFromSwift()

final class KeroAuthSheet: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = KeroAuthSheet()
    var session: ASWebAuthenticationSession?
    var finished = false

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let windows = scenes.flatMap { $0.windows }
        return windows.first(where: { $0.isKeyWindow }) ?? windows.first ?? ASPresentationAnchor()
    }
}

/// Show a sign-in page (Google, Dropbox, OneDrive) in a sheet inside Kero. The
/// page redirects to Kero's local callback (http://127.0.0.1:<port>), which Rust
/// is listening on; Rust closes the sheet when the code has arrived.
@_cdecl("kero_auth_open")
public func keroAuthOpen(_ url: UnsafePointer<CChar>) {
    let text = String(cString: url)
    DispatchQueue.main.async {
        guard let target = URL(string: text) else { return }
        KeroAuthSheet.shared.session?.cancel()
        KeroAuthSheet.shared.finished = false
        // The callback scheme is never used (the redirect goes to the loopback
        // address); closing the sheet reports a cancellation.
        let session = ASWebAuthenticationSession(url: target, callbackURLScheme: "kero-auth") { _, error in
            let sheet = KeroAuthSheet.shared
            if !sheet.finished, let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin {
                keroAuthCancelledFromSwift()
            }
            sheet.session = nil
        }
        session.presentationContextProvider = KeroAuthSheet.shared
        session.prefersEphemeralWebBrowserSession = false
        KeroAuthSheet.shared.session = session
        session.start()
    }
}

@_cdecl("kero_auth_close")
public func keroAuthClose() {
    DispatchQueue.main.async {
        let sheet = KeroAuthSheet.shared
        sheet.finished = true
        sheet.session?.cancel()
        sheet.session = nil
    }
}

/// Save the widget's data (JSON) where the widget extension can read it, then
/// ask WidgetKit to redraw.
@_cdecl("kero_widget_update")
public func keroWidgetUpdate(_ json: UnsafePointer<CChar>) {
    let text = String(cString: json)
    if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: keroAppGroup),
       let data = text.data(using: .utf8) {
        try? data.write(to: dir.appendingPathComponent("widget.json"), options: .atomic)
    }
    DispatchQueue.main.async {
        WidgetCenter.shared.reloadAllTimelines()
    }
}

/// Expiry of the provisioning profile this install was signed with (Unix
/// seconds), or 0 when there is none (App Store / TestFlight builds).
@_cdecl("kero_profile_expiry")
public func keroProfileExpiry() -> Double {
    guard let path = Bundle.main.path(forResource: "embedded", ofType: "mobileprovision"),
          let raw = try? Data(contentsOf: URL(fileURLWithPath: path)),
          let text = String(data: raw, encoding: .isoLatin1),
          let start = text.range(of: "<?xml"),
          let end = text.range(of: "</plist>")
    else { return 0 }
    let plist = String(text[start.lowerBound..<end.upperBound])
    guard let data = plist.data(using: .isoLatin1),
          let obj = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
          let date = obj["ExpirationDate"] as? Date
    else { return 0 }
    return date.timeIntervalSince1970
}
