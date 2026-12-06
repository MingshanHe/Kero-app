// Native pieces of Kero for iPhone, called from Rust (src-tauri/src/ios_bridge.rs)
// through function pointers handed over at launch:
// the in-app sign-in sheet, the home-screen widgets' shared data and what was tapped
// on them, the date a free-account install expires, the share sheet, and in-app purchases
// (KeroStore.swift).

import AuthenticationServices
import Foundation
import UIKit
import WebKit
import WidgetKit

/// The App Group shared by the app and the widget. Normally "group.app.kero.mobile";
/// AltStore / SideStore re-sign with the user's own Apple ID and rename it (they
/// list the new name under ALTAppGroups in the app's Info.plist), so look it up.
func keroAppGroupID() -> String {
    var candidates: [String] = []
    var bundles = [Bundle.main]
    // Inside the widget extension (Kero.app/PlugIns/KeroWidget.appex): the app's bundle too.
    let host = Bundle.main.bundleURL.deletingLastPathComponent().deletingLastPathComponent()
    if host.pathExtension == "app", let b = Bundle(url: host) { bundles.append(b) }
    for b in bundles {
        if let groups = b.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] { candidates += groups }
    }
    for b in bundles {
        if var id = b.bundleIdentifier {
            if id.hasSuffix(".widget") { id = String(id.dropLast(".widget".count)) }
            candidates.append("group." + id)
        }
    }
    candidates.append("group.app.kero.mobile")
    let fm = FileManager.default
    return candidates.first { fm.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil } ?? "group.app.kero.mobile"
}

/// Called from main.mm before the app starts: give Rust the helpers below.
@_cdecl("kero_bridge_register")
public func keroBridgeRegister() {
    kero_set_bridge(keroAuthOpen, keroAuthClose, keroWidgetUpdate, keroProfileExpiry)
    kero_set_share_bridge(keroShareFile)
    kero_set_widget_bridge(keroWidgetTakeActions)
    kero_set_store_bridge(keroStoreRequest)
    keroFullScreenWebView()
}

// MARK: - Full-screen web view

private func findWebView(in view: UIView) -> WKWebView? {
    if let web = view as? WKWebView { return web }
    for sub in view.subviews {
        if let web = findWebView(in: sub) { return web }
    }
    return nil
}

/// Let the page draw under the home indicator too (the tab bar handles the safe
/// area itself), with the system grouped background behind it in light and dark.
/// Applied a few times after launch in case the web view is laid out again.
func keroFullScreenWebView(attempt: Int = 0, applied: Int = 0) {
    DispatchQueue.main.asyncAfter(deadline: .now() + (applied == 0 ? 0.3 : 0.8)) {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
        guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.first,
              let web = findWebView(in: window), let host = web.superview
        else {
            if attempt < 30 { keroFullScreenWebView(attempt: attempt + 1, applied: applied) }
            return
        }
        NSLog("Kero layout: window %@ web %@ safe %@ insets %@", NSCoder.string(for: window.bounds), NSCoder.string(for: web.frame), NSCoder.string(for: window.safeAreaInsets), NSCoder.string(for: web.scrollView.adjustedContentInset))
        window.backgroundColor = .systemGroupedBackground
        var view: UIView? = host
        while let v = view, v !== window {
            v.backgroundColor = .systemGroupedBackground
            v.clipsToBounds = false
            view = v.superview
        }
        web.isOpaque = false
        web.backgroundColor = .systemGroupedBackground
        web.scrollView.backgroundColor = .systemGroupedBackground
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.contentInset = .zero
        NSLayoutConstraint.deactivate(host.constraints.filter { $0.firstItem === web || $0.secondItem === web })
        web.translatesAutoresizingMaskIntoConstraints = true
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        // WebKit sizes the page's viewport from the scroll view's insets and only
        // looks again when the frame changes: nudge the size so it re-measures.
        let target = host.convert(window.bounds, from: window)
        web.frame = CGRect(x: target.minX, y: target.minY, width: target.width, height: target.height - 1)
        web.layoutIfNeeded()
        DispatchQueue.main.async {
            web.frame = target
            web.setNeedsLayout()
            NSLog("Kero layout applied: web %@ insets %@", NSCoder.string(for: web.frame), NSCoder.string(for: web.scrollView.adjustedContentInset))
        }
        if applied < 3 { keroFullScreenWebView(attempt: 0, applied: applied + 1) }
    }
}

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
func keroAuthOpen(_ url: UnsafePointer<CChar>?) {
    guard let url else { return }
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
                kero_auth_cancelled()
            }
            sheet.session = nil
        }
        session.presentationContextProvider = KeroAuthSheet.shared
        session.prefersEphemeralWebBrowserSession = false
        KeroAuthSheet.shared.session = session
        session.start()
    }
}

func keroAuthClose() {
    DispatchQueue.main.async {
        let sheet = KeroAuthSheet.shared
        sheet.finished = true
        sheet.session?.cancel()
        sheet.session = nil
    }
}

/// Save the widget's data (JSON) where the widget extension can read it, then
/// ask WidgetKit to redraw.
func keroWidgetUpdate(_ json: UnsafePointer<CChar>?) {
    guard let json else { return }
    let text = String(cString: json)
    if let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: keroAppGroupID()),
       let data = text.data(using: .utf8) {
        try? data.write(to: dir.appendingPathComponent("widget.json"), options: .atomic)
    }
    DispatchQueue.main.async {
        WidgetCenter.shared.reloadAllTimelines()
    }
}

/// Hand Rust what was tapped on the widgets since last time, and empty the list. The
/// widgets' buttons (KeroWidget/KeroActions.swift) add to widget-actions.json in the App
/// Group folder; the app applies each tap with its own rules. The file is moved aside
/// before it is read, so a tap that lands at the same moment starts a new list instead
/// of being lost. Each list goes to Rust through `kero_widget_actions` before this returns.
func keroWidgetTakeActions() {
    let fm = FileManager.default
    guard let dir = fm.containerURL(forSecurityApplicationGroupIdentifier: keroAppGroupID()) else { return }
    let queue = dir.appendingPathComponent("widget-actions.json")
    let taken = dir.appendingPathComponent("widget-actions.taken.json")
    // First what an earlier call moved aside but could not hand over, then the list itself.
    for step in 0..<2 {
        if step == 1 {
            guard (try? fm.moveItem(at: queue, to: taken)) != nil else { break }
        }
        guard let data = try? Data(contentsOf: taken) else { continue }
        try? fm.removeItem(at: taken)
        if let text = String(data: data, encoding: .utf8) {
            text.withCString { kero_widget_actions($0) }
        }
    }
}

// MARK: - Share sheet

/// Put up the system share sheet (AirDrop, Save to Files, Mail, Messages…) for a file: an
/// export, a receipt, a paper's PDF. Rust passes the file's full path (src-tauri/src/share.rs).
func keroShareFile(_ path: UnsafePointer<CChar>?) {
    guard let path else { return }
    let url = URL(fileURLWithPath: String(cString: path))
    DispatchQueue.main.async {
        let windows = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap { $0.windows }
        guard let window = windows.first(where: { $0.isKeyWindow }) ?? windows.first,
              var top = window.rootViewController
        else { return }
        // Over whatever is on top already (a photo picker, another sheet).
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        // An iPad shows it as a popover, which has to hang on something: the middle of the
        // screen, without an arrow.
        if let popover = sheet.popoverPresentationController, let anchor = top.view {
            popover.sourceView = anchor
            popover.sourceRect = CGRect(x: anchor.bounds.midX, y: anchor.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        top.present(sheet, animated: true)
    }
}

/// Expiry of the provisioning profile this install was signed with (Unix
/// seconds), or 0 when there is none (App Store / TestFlight builds) or it
/// lasts a year (a paid developer account: Xcode or the website install), so
/// only the 7-day installs of a free Apple ID get the reminder.
func keroProfileExpiry() -> Double {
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
    if let created = obj["CreationDate"] as? Date, date.timeIntervalSince(created) > 30 * 86400 { return 0 }
    return date.timeIntervalSince1970
}
