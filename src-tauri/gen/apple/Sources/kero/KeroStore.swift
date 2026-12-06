// In-app purchase of Kero Pro (StoreKit 2), asked for by Rust (src-tauri/src/storekit.rs) through
// the function pointer handed over in keroBridgeRegister. Every answer goes back as JSON through
// kero_store_reply; Rust decides what it means for the license.
//
// One auto-renewable monthly subscription. Nothing here needs a sign-in: the subscription belongs
// to the Apple ID, StoreKit keeps it on the device (it works offline), and "Restore Purchases" asks
// the App Store again. The app re-checks whenever it comes to the foreground, so an ended
// subscription is noticed without a restart.

import Foundation
import StoreKit
import UIKit

/// Rust's request: {"id": n, "op": "product" | "purchase" | "restore" | "entitlements" | "manage",
/// "productId": "…", "accountToken": "<uuid>"}. Returns at once; the answer comes later.
func keroStoreRequest(_ json: UnsafePointer<CChar>?) {
    guard let json,
          let data = String(cString: json).data(using: .utf8),
          let req = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    else { return }
    let id = (req["id"] as? NSNumber)?.int64Value ?? 0
    let op = req["op"] as? String ?? ""
    let productID = req["productId"] as? String ?? ""
    let token = (req["accountToken"] as? String).flatMap { UUID(uuidString: $0) }
    KeroStore.shared.listen(productID: productID)
    Task {
        var reply = await KeroStore.shared.run(op: op, productID: productID, token: token)
        reply["id"] = NSNumber(value: id)
        reply["op"] = op
        reply["productId"] = productID
        keroStoreSend(reply)
    }
}

private func keroStoreSend(_ reply: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: reply),
          let text = String(data: data, encoding: .utf8)
    else { return }
    text.withCString { kero_store_reply($0) }
}

final class KeroStore {
    static let shared = KeroStore()
    private var listener: Task<Void, Never>?
    private var foreground: NSObjectProtocol?
    private let lock = NSLock()

    /// Transactions that arrive by themselves: a renewal, an Ask to Buy approved later, a purchase
    /// on another device with the same Apple ID, a refund. Each one is finished and reported as
    /// "update" with what is owned now; so is every return to the foreground (the subscription
    /// may have ended or been cancelled meanwhile). Started with the first request (Rust asks at
    /// every launch).
    func listen(productID: String) {
        lock.lock()
        defer { lock.unlock() }
        guard listener == nil else { return }
        listener = Task.detached {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                await transaction.finish()
                guard transaction.productID == productID else { continue }
                await KeroStore.shared.report(productID: productID)
            }
        }
        foreground = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil
        ) { _ in
            Task { await KeroStore.shared.report(productID: productID) }
        }
    }

    func report(productID: String) async {
        var reply = await owned(productID: productID)
        reply["id"] = NSNumber(value: 0)
        reply["op"] = "update"
        reply["productId"] = productID
        keroStoreSend(reply)
    }

    /// Whether this Apple ID has the subscription now (not expired, not refunded): "entitled",
    /// and when it has, "transactionId" (the original purchase) and "expires" (ISO 8601, the end
    /// of the period paid for).
    func owned(productID: String) async -> [String: Any] {
        let now = Date()
        for await result in Transaction.currentEntitlements {
            guard case .verified(let t) = result, t.productID == productID, t.revocationDate == nil else { continue }
            if let end = t.expirationDate, end < now { continue }
            var reply: [String: Any] = ["entitled": true, "transactionId": String(t.originalID)]
            if let end = t.expirationDate { reply["expires"] = ISO8601DateFormatter().string(from: end) }
            return reply
        }
        return ["entitled": false]
    }

    @MainActor
    private func activeScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }

    private static func unit(_ u: Product.SubscriptionPeriod.Unit) -> String {
        switch u {
        case .day: return "day"
        case .week: return "week"
        case .month: return "month"
        case .year: return "year"
        @unknown default: return "month"
        }
    }

    func run(op: String, productID: String, token: UUID?) async -> [String: Any] {
        do {
            switch op {
            case "product":
                guard let p = try await Product.products(for: [productID]).first else { return ["found": false] }
                var reply: [String: Any] = ["found": true, "price": p.displayPrice, "name": p.displayName]
                if let sub = p.subscription {
                    reply["periodValue"] = sub.subscriptionPeriod.value
                    reply["periodUnit"] = KeroStore.unit(sub.subscriptionPeriod.unit)
                    // A free trial, shown only to an Apple ID that has not had one yet.
                    if let offer = sub.introductoryOffer, offer.paymentMode == .freeTrial,
                       await sub.isEligibleForIntroOffer {
                        reply["trialValue"] = offer.period.value * max(offer.periodCount, 1)
                        reply["trialUnit"] = KeroStore.unit(offer.period.unit)
                    }
                }
                return reply
            case "purchase":
                guard let p = try await Product.products(for: [productID]).first else {
                    return ["error": "not_found", "message": "Kero Pro is not available in the App Store right now."]
                }
                var options: Set<Product.PurchaseOption> = []
                if let token { options.insert(.appAccountToken(token)) }
                let scene = await activeScene()
                let result: Product.PurchaseResult
                if let scene {
                    result = try await p.purchase(confirmIn: scene, options: options)
                } else {
                    result = try await p.purchase(options: options)
                }
                switch result {
                case .success(let verification):
                    guard case .verified(let t) = verification else {
                        return ["error": "unverified", "message": "The App Store could not verify this purchase."]
                    }
                    await t.finish()
                    return await owned(productID: productID)
                case .userCancelled:
                    return ["error": "cancelled"]
                case .pending:
                    return ["error": "pending"]
                @unknown default:
                    return ["error": "unknown"]
                }
            case "restore", "entitlements":
                if op == "restore" { try await AppStore.sync() }
                return await owned(productID: productID)
            case "manage":
                // Apple's own sheet to change or cancel the subscription; then what is owned now.
                if let scene = await activeScene() {
                    try await AppStore.showManageSubscriptions(in: scene)
                }
                return await owned(productID: productID)
            default:
                return ["error": "unknown_op"]
            }
        } catch {
            return ["error": "failed", "message": error.localizedDescription]
        }
    }
}
