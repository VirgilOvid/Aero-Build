import Capacitor
import UIKit

/// The page with Aero's own plugins.
final class AeroViewController: CAPBridgeViewController {
    private var cover: UIView?

    /// During a ride, a swipe from the top or bottom edge has to be made twice.
    /// Leaving Aero by accident would pause the ride.
    var riding = false {
        didSet { setNeedsUpdateOfScreenEdgesDeferringSystemGestures() }
    }

    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge {
        riding ? [.top, .bottom] : []
    }

    override func capacitorDidLoad() {
        for plugin in [DevicePlugin(), KeyVaultPlugin(), FilesPlugin(), LanPlugin()] {
            bridge?.registerPluginInstance(plugin)
        }
    }

    /// The launch screen stays until the page has drawn its first screen.
    override func viewDidLoad() {
        super.viewDidLoad()
        guard let cover = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view
        else { return }
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(cover)
        self.cover = cover
        // A page that can't start shows its own message.
        DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self] in self?.ready() }
    }

    func ready() {
        cover?.removeFromSuperview()
        cover = nil
    }
}
