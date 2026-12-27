import Capacitor
import Security

/// API keys, the sync key and the account's key, each in its own Keychain item.
/// They stay on this device and out of its backups.
@objc(KeyVaultPlugin)
final class KeyVaultPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "KeyVaultPlugin"
    let jsName = "KeyVault"
    let pluginMethods: [CAPPluginMethod] = ["get", "set", "clear"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)!
    }

    private static let installed = "aero.installed"

    /// The Keychain survives when the app is deleted. The rider's data doesn't, so
    /// neither do the keys.
    override func load() {
        guard !UserDefaults.standard.bool(forKey: Self.installed) else { return }
        for name in ["credentials", "sync", "account"] { SecItemDelete(query(name) as CFDictionary) }
        UserDefaults.standard.set(true, forKey: Self.installed)
    }

    private func query(_ name: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "app.aero.trainer",
            kSecAttrAccount as String: name
        ]
    }

    private func item(_ call: CAPPluginCall) -> [String: Any] {
        let name = call.getString("name", "")
        return query(name == "sync" || name == "account" ? name : "credentials")
    }

    @objc func get(_ call: CAPPluginCall) {
        var search = item(call)
        search[kSecReturnData as String] = true
        var found: CFTypeRef?
        let status = SecItemCopyMatching(search as CFDictionary, &found)
        if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
        } else if status == errSecSuccess, let data = found as? Data, let value = String(data: data, encoding: .utf8) {
            call.resolve(["value": value])
        } else {
            call.reject("Could not read saved keys")
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let value = call.getString("value") else { return call.reject("Nothing to save") }
        let content: [String: Any] = [
            kSecValueData as String: Data(value.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(item(call) as CFDictionary, content as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(item(call).merging(content) { $1 } as CFDictionary, nil)
        }
        if status == errSecSuccess { call.resolve() } else { call.reject("Could not save keys") }
    }

    @objc func clear(_ call: CAPPluginCall) {
        let status = SecItemDelete(item(call) as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Could not remove saved keys")
        }
    }
}
