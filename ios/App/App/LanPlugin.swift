import Capacitor
import CryptoKit
import UIKit

/// Requests to the rider's own computer (sync.py). It has a certificate that it
/// made itself, so no authority can vouch for it. The rider's code does, once.
/// After that, only the same certificate will do.
@objc(LanPlugin)
final class LanPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "LanPlugin"
    let jsName = "Lan"
    let pluginMethods: [CAPPluginMethod] = ["certificate", "request"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)!
    }

    /// Only looks at the certificate. Nothing is sent.
    @objc func certificate(_ call: CAPPluginCall) {
        guard let url = url(call) else { return call.reject("No connection", "unreachable") }
        let model = UIDevice.current.model
        // The first time, iOS asks whether Aero may use the local network.
        LanRequest(URLRequest(url: url), expected: nil, patience: 60) { answer in
            if let seen = answer.seen {
                call.resolve(["fingerprint": seen, "model": model])
            } else {
                call.reject("No connection", "unreachable")
            }
        }.start()
    }

    @objc func request(_ call: CAPPluginCall) {
        let fingerprint = call.getString("fingerprint", "")
        guard !fingerprint.isEmpty else { return call.reject("Another certificate", "certificate") }
        guard let url = url(call) else { return call.reject("No connection", "unreachable") }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer " + call.getString("key", ""), forHTTPHeaderField: "Authorization")
        request.httpBody = Data(base64Encoded: call.getString("body", "")) ?? Data()
        LanRequest(request, expected: fingerprint, patience: LanRequest.connect) { answer in
            if let status = answer.status {
                call.resolve(["status": status, "body": answer.body.base64EncodedString()])
            } else if let seen = answer.seen, seen != fingerprint {
                call.reject("Another certificate", "certificate")
            } else {
                call.reject("No connection", "unreachable")
            }
        }.start()
    }

    private func url(_ call: CAPPluginCall) -> URL? {
        var url = URLComponents()
        url.scheme = "https"
        url.host = call.getString("host", "")
        url.port = call.getInt("port", 0)
        url.path = "/" + call.getString("path", "")
        return url.url
    }
}

/// One request that accepts one certificate. Without one to expect, it only notes
/// which it saw and ends there.
private final class LanRequest: NSObject, URLSessionDataDelegate {
    struct Answer {
        var seen: String?
        var status: Int?
        var body = Data()
    }

    static let connect: TimeInterval = 6
    private static let answering: TimeInterval = 30
    private static let maxBytes = 16_000_000

    private let request: URLRequest
    private let expected: String?
    private let patience: TimeInterval
    private let queue = OperationQueue()
    private var done: ((Answer) -> Void)?
    private var answer = Answer()
    private var session: URLSession!

    init(_ request: URLRequest, expected: String?, patience: TimeInterval, done: @escaping (Answer) -> Void) {
        self.request = request
        self.expected = expected
        self.patience = patience
        self.done = done
        super.init()
        queue.maxConcurrentOperationCount = 1
        let settings = URLSessionConfiguration.ephemeral
        settings.connectionProxyDictionary = [:]
        settings.timeoutIntervalForRequest = Self.answering
        settings.waitsForConnectivity = true
        // The session keeps this object alive until it ends.
        session = URLSession(configuration: settings, delegate: self, delegateQueue: queue)
    }

    func start() {
        session.dataTask(with: request).resume()
        giveUp(after: Self.connect)
    }

    /// Without a connection by then, the computer isn't there.
    private func giveUp(after seconds: TimeInterval) {
        DispatchQueue.global().asyncAfter(deadline: .now() + seconds) { [weak self] in
            self?.queue.addOperation { [weak self] in
                guard let self, answer.seen == nil, seconds >= wait else { return }
                finish()
            }
        }
    }

    private var wait = LanRequest.connect

    func urlSession(_ session: URLSession, taskIsWaitingForConnectivity task: URLSessionTask) {
        guard patience > wait else { return }
        wait = patience
        giveUp(after: patience)
    }

    private func finish() {
        session.invalidateAndCancel()
        done?(answer)
        done = nil
    }

    func urlSession(
        _ session: URLSession,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let own = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first
        else { return completionHandler(.cancelAuthenticationChallenge, nil) }
        let print = SHA256.hash(data: SecCertificateCopyData(own) as Data).map { String(format: "%02x", $0) }.joined()
        answer.seen = print
        if print == expected {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            completionHandler(.cancelAuthenticationChallenge, nil)
        }
    }

    /// Never follows a redirect with the key attached.
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        answer.body.append(data)
        if answer.body.count > Self.maxBytes { dataTask.cancel() }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if error == nil { answer.status = (task.response as? HTTPURLResponse)?.statusCode }
        finish()
    }
}
