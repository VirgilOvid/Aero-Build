import Capacitor
import CoreBluetooth
import UIKit
import UserNotifications

/// The parts of the iPhone that the screens need and a web page can't reach.
@objc(DevicePlugin)
final class DevicePlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    let identifier = "DevicePlugin"
    let jsName = "AeroDevice"
    let pluginMethods: [CAPPluginMethod] = ["ready", "ride", "status", "hold", "letGo", "haptic", "bluetooth"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)!
    }

    private static let ride = "ride"
    private static let warning = "warning"
    private var trainer: RideGuard!
    private var riding = false
    private var running = false

    override func load() {
        trainer = RideGuard(
            attempt: { TrainerRelease($0, on: $1, result: $2) },
            result: { confirmed in if !confirmed { Self.warn() } }
        )
        bridge?.notificationRouter.localNotificationHandler = self
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(left), name: UIApplication.didEnterBackgroundNotification, object: nil)
        center.addObserver(self, selector: #selector(back), name: UIApplication.willEnterForegroundNotification, object: nil)
        center.addObserver(self, selector: #selector(closing), name: UIApplication.willTerminateNotification, object: nil)
    }

    /// The first screen is drawn, so the launch screen can go.
    @objc func ready(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            (self.bridge?.viewController as? AeroViewController)?.ready()
            call.resolve()
        }
    }

    /// Full screen while riding, with the screen kept on. Trainer control runs in
    /// the page, which iOS stops when the screen goes off.
    @objc func ride(_ call: CAPPluginCall) {
        let active = call.getBool("active", false)
        DispatchQueue.main.async {
            self.riding = active
            if !active { self.running = false }
            UIApplication.shared.isIdleTimerDisabled = active
            self.bridge?.statusBarVisible = !active
            (self.bridge?.viewController as? AeroViewController)?.riding = active
            // iOS shows its question once. Without it a ride still works, but
            // nobody hears of a trainer that didn't confirm.
            if active { UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in } }
            call.resolve()
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        let running = call.getBool("running", false)
        DispatchQueue.main.async {
            self.running = self.riding && running
            call.resolve()
        }
    }

    /// A trainer on ANT+ needs a USB stick, so here it always has a Bluetooth address.
    @objc func hold(_ call: CAPPluginCall) {
        trainer.hold(call.getString("address", ""))
        call.resolve()
    }

    @objc func letGo(_ call: CAPPluginCall) {
        trainer.letGo()
        call.resolve()
    }

    @objc func haptic(_ call: CAPPluginCall) {
        let confirm = call.getString("kind") == "confirm"
        DispatchQueue.main.async {
            if confirm {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } else {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
            call.resolve()
        }
    }

    /// Whether Aero may use Bluetooth. Looking never shows a prompt.
    @objc func bluetooth(_ call: CAPPluginCall) {
        let state: String
        switch CBManager.authorization {
        case .allowedAlways: state = "granted"
        case .notDetermined: state = "prompt"
        default: state = "denied"
        }
        call.resolve(["state": state])
    }

    /// iOS soon stops the page, and with it the ride. So a ride pauses, as with its
    /// own button, and goes on only when the rider wants it.
    @objc private func left() {
        let paused = running
        if paused { bridge?.triggerWindowJSEvent(eventName: "aero:act", data: "{ \"action\": \"pause\" }") }
        var task = UIBackgroundTaskIdentifier.invalid
        let end = {
            guard task != .invalid else { return }
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        var waiting = true
        task = UIApplication.shared.beginBackgroundTask(withName: "Release the trainer") {
            if waiting { Self.warn() }
            end()
        }
        trainer.leave { outcome in
            DispatchQueue.main.async { waiting = false }
            if paused && outcome != .unknown {
                Self.notify(Self.ride, "Ride paused", outcome == .released ? "The trainer is released." : "")
            }
            // The page may still be saving.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: end)
        }
    }

    @objc private func back() {
        trainer.comeBack()
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [Self.ride])
    }

    @objc private func closing() {
        trainer.close(within: 4)
    }

    private static func warn() {
        notify(warning, "Check the trainer", "Aero couldn't confirm that resistance is off.")
    }

    /// Nothing appears unless the rider has allowed it.
    private static func notify(_ id: String, _ title: String, _ body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        if id == warning { content.sound = .default }
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /// The page can hang while Aero is on screen, so the warning shows there too.
    func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        notification.request.identifier == Self.warning ? [.banner, .list, .sound] : []
    }

    func didReceive(response: UNNotificationResponse) {}
}
