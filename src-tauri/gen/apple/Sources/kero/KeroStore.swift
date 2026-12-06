// In-app purchase of Kero Pro (StoreKit 2), asked for by Rust (src-tauri/src/storekit.rs) through
// the function pointer handed over in keroBridgeRegister. Every answer goes back as JSON through
// kero_store_reply; Rust decides what it means for the license.
//
// One non-consumable product. Nothing here needs a sign-in: the purchase belongs to the Apple ID,
// StoreKit keeps it on the device (it works offline), and "Restore Purchases" asks the App Store
// again.

import Foundation
import StoreKit
import UIKit

/// Rust's request: {"id": n, "op": "product" | "purchase" | "restore" | "entitlements",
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
    private let lock = NSLock()

    /// Transactions that arrive by themselves: an Ask to Buy approved later, a purchase on another
    /// device with the same Apple ID, a refund. Each one is finished and reported as "update"
    /// with what is owned now. Started with the first request (Rust asks at every launch).
    func listen(productID: String) {
        lock.lock()
        defer { lock.unlock() }
        guard listener == nil else { return }
        listener = Task.detached {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result else { continue }
                await transaction.finish()
                guard transaction.productID == productID else { continue }
                let (has, original) = await KeroStore.shared.owned(productID: productID)
                var reply: [String: Any] = ["id": 0, "op": "update", "productId": productID, "entitled": has]
                if let original { reply["transactionId"] = original }
                keroStoreSend(reply)
            }
        }
    }

    /// Whether this Apple ID owns the product now (not refunded), and the purchase's original
    /// transaction id.
    func owned(productID: String) async -> (Bool, String?) {
        for await result in Transaction.currentEntitlements {
            if case .verified(let t) = result, t.productID == productID, t.revocationDate == nil {
                return (true, String(t.originalID))
            }
        }
        return (false, nil)
    }

    func run(op: String, productID: String, token: UUID?) async -> [String: Any] {
        do {
            switch op {
            case "product":
                guard let p = try await Product.products(for: [productID]).first else { return ["found": false] }
                return ["found": true, "price": p.displayPrice, "name": p.displayName]
            case "purchase":
                guard let p = try await Product.products(for: [productID]).first else {
                    return ["error": "not_found", "message": "Kero Pro is not available in the App Store right now."]
                }
                var options: Set<Product.PurchaseOption> = []
                if let token { options.insert(.appAccountToken(token)) }
                let scene = await MainActor.run { () -> UIScene? in
                    let scenes = UIApplication.shared.connectedScenes
                    return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
                }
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
                    return ["entitled": t.revocationDate == nil, "transactionId": String(t.originalID)]
                case .userCancelled:
                    return ["error": "cancelled"]
                case .pending:
                    return ["error": "pending"]
                @unknown default:
                    return ["error": "unknown"]
                }
            case "restore", "entitlements":
                if op == "restore" { try await AppStore.sync() }
                let (has, original) = await owned(productID: productID)
                var reply: [String: Any] = ["entitled": has]
                if let original { reply["transactionId"] = original }
                return reply
            default:
                return ["error": "unknown_op"]
            }
        } catch {
            return ["error": "failed", "message": error.localizedDescription]
        }
    }
}
