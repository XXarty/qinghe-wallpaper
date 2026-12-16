import Foundation
import CoreLocation

// Loaded in the app's main process so macOS assigns the prompt to the app
// named in Info.plist. Delegate callbacks arrive on that same run loop.
private final class LocationRequest: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var prompted = false
    private var requested = false
    private(set) var status: Int32 = 0
    private(set) var latitude = 0.0
    private(set) var longitude = 0.0

    func start() {
        manager.desiredAccuracy = kCLLocationAccuracyKilometer
        manager.delegate = self
        locationManagerDidChangeAuthorization(manager)
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard status == 0 else { return }
        switch manager.authorizationStatus {
        case .notDetermined:
            guard !prompted else { return }
            prompted = true
            manager.requestWhenInUseAuthorization()
        case .denied, .restricted:
            status = -1
        case .authorizedAlways: // macOS reports its grant with this status.
            guard !requested else { return }
            requested = true
            manager.requestLocation()
        default:
            status = -2
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard status == 0 else { return }
        guard let fix = locations.last, fix.horizontalAccuracy >= 0,
              abs(fix.timestamp.timeIntervalSinceNow) <= 120,
              CLLocationCoordinate2DIsValid(fix.coordinate) else {
            status = -2
            return
        }
        // Discard the precise coordinate before the call crosses into JS.
        latitude = (fix.coordinate.latitude * 100).rounded() / 100
        longitude = (fix.coordinate.longitude * 100).rounded() / 100
        status = 1
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        status = (error as? CLError)?.code == .denied ? -1 : -2
    }

    func stop() {
        manager.delegate = nil
        if requested { manager.stopUpdatingLocation() } // Cancel a pending one-shot.
    }
}

private var active: LocationRequest?

@_cdecl("qingheLocationStart")
public func start() -> Int32 {
    guard Thread.isMainThread, active == nil,
          Bundle.main.object(forInfoDictionaryKey: "NSLocationUsageDescription") != nil,
          Bundle.main.object(forInfoDictionaryKey: "NSLocationWhenInUseUsageDescription") != nil
    else { return -2 }
    let request = LocationRequest()
    active = request
    request.start()
    return 0
}

@_cdecl("qingheLocationPoll")
public func poll(_ output: UnsafeMutablePointer<Double>) -> Int32 {
    guard Thread.isMainThread, let request = active else { return -2 }
    if request.status == 1 {
        output[0] = request.latitude
        output[1] = request.longitude
    }
    return request.status
}

@_cdecl("qingheLocationStop")
public func stop() {
    guard Thread.isMainThread else { return }
    active?.stop()
    active = nil
}
