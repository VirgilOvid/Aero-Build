import CoreBluetooth

/// Sends one FTMS Stop to the trainer. iOS shares the radio link between this
/// connection and the page's, so it also works while the page hangs and still
/// holds its own.
final class TrainerRelease: NSObject, Release, CBCentralManagerDelegate, CBPeripheralDelegate {
    private static let service = CBUUID(string: "1826")
    private static let control = CBUUID(string: "2AD9")
    private static let requestControl = Data([0])
    private static let stop = Data([8, 1])
    /// The trainer is connected already, so its answer takes well under a second.
    private static let limit = 7.0

    private let address: UUID
    private var result: ((Bool) -> Void)?
    private var central: CBCentralManager?
    private var trainer: CBPeripheral?
    private var timeout: DispatchWorkItem?

    /// The result arrives on the queue: whether the trainer confirmed the stop.
    init(_ address: UUID, on queue: DispatchQueue, result: @escaping (Bool) -> Void) {
        self.address = address
        self.result = result
        super.init()
        let timeout = DispatchWorkItem { [weak self] in self?.finish(false) }
        self.timeout = timeout
        queue.asyncAfter(deadline: .now() + Self.limit, execute: timeout)
        central = CBCentralManager(delegate: self, queue: queue, options: [CBCentralManagerOptionShowPowerAlertKey: false])
    }

    func cancel() {
        result = nil
        close()
    }

    private func finish(_ released: Bool) {
        guard let result else { return }
        self.result = nil
        close()
        result(released)
    }

    private func close() {
        timeout?.cancel()
        // Ends only this class's part of the link. The page keeps its own.
        if let trainer, central?.state == .poweredOn { central?.cancelPeripheralConnection(trainer) }
        trainer?.delegate = nil
        central?.delegate = nil
        central = nil
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        switch central.state {
        case .poweredOn:
            guard let trainer = central.retrievePeripherals(withIdentifiers: [address]).first else { return finish(false) }
            self.trainer = trainer
            trainer.delegate = self
            central.connect(trainer)
        case .unknown, .resetting:
            break
        default:
            finish(false)
        }
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        peripheral.discoverServices([Self.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        finish(false)
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        finish(false)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let service = peripheral.services?.first(where: { $0.uuid == Self.service }) else { return finish(false) }
        peripheral.discoverCharacteristics([Self.control], for: service)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let control = service.characteristics?.first(where: { $0.uuid == Self.control }) else { return finish(false) }
        peripheral.setNotifyValue(true, for: control)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor control: CBCharacteristic, error: Error?) {
        if error != nil { return finish(false) }
        peripheral.writeValue(Self.requestControl, for: control, type: .withResponse)
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor control: CBCharacteristic, error: Error?) {
        if error != nil { finish(false) }
    }

    /// The answer to a command: 128, the command, then 1 for success.
    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor control: CBCharacteristic, error: Error?) {
        guard control.uuid == Self.control, let value = control.value, value.count >= 3 else { return }
        let answer = [UInt8](value)
        guard answer[0] == 128 else { return }
        // Stop even if the trainer says that it won't hand over control.
        if answer[1] == 0 {
            peripheral.writeValue(Self.stop, for: control, type: .withResponse)
        } else if answer[1] == 8 {
            finish(answer[2] == 1)
        }
    }
}
