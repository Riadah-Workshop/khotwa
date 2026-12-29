import Foundation

// The driver's phone records the bus's place about once a second while a trip is open and sends the points in batches (docs/SCHOOL-BUS.md, «The path, second by second»).
// This file is the part that does not touch the phone's sensors: what is kept, in what order, what is left out, how many go in one batch, and how the points that were not
// sent yet survive a closed app. BusTracker.swift does the rest.

/// One recorded point of the path, in the form the server takes (lib/bus-track.ts): `[milliseconds since 1970, latitude, longitude, speed in m/s, heading, accuracy in m]`,
/// the last three -1 when the phone does not know them.
struct BusTrackPoint: Codable, Equatable {
    var at: Int64
    var lat: Double
    var lng: Double
    var speed: Double
    var heading: Double
    var accuracy: Double

    /// The wire form: six numbers.
    var row: [Double] { [Double(at), lat, lng, speed, heading, accuracy] }
}

/// The points of one trip that were recorded and not yet sent. They are kept on the phone only until the server has them (and are deleted at once when the person signs out or the
/// server refuses the trip).
struct BusTrackQueue: Codable, Equatable {
    /// A point sooner than this after the last is the same point (the server keeps none closer than 0.8 s).
    static let minGapMs: Int64 = 900
    /// A point less sure than this (metres) would put the bus on the wrong street: the server leaves it out, so it is not sent.
    static let maxAccuracyM = 150.0
    /// The most points one request carries (the server's limit).
    static let maxBatch = 400
    /// Two hours of points a second. A phone without a signal for longer drops the oldest: the server takes a closed trip's points for two hours only.
    static let maxHeld = 7200
    /// Points older than this are not worth sending: the server would refuse them for a trip that closed that long ago.
    static let maxAgeMs: Int64 = 3 * 3_600_000

    var tripId: String
    private(set) var points: [BusTrackPoint] = []

    init(tripId: String) {
        self.tripId = tripId
    }

    var isEmpty: Bool { points.isEmpty }
    var count: Int { points.count }

    /// Adds a point; false when it was left out (not a place, not sure enough, or not later than the last by the minimum gap).
    @discardableResult
    mutating func add(_ point: BusTrackPoint) -> Bool {
        guard point.lat.isFinite, point.lng.isFinite, abs(point.lat) <= 90, abs(point.lng) <= 180 else { return false }
        guard point.accuracy >= 0, point.accuracy <= BusTrackQueue.maxAccuracyM else { return false }
        if let last = points.last, point.at - last.at < BusTrackQueue.minGapMs { return false }
        points.append(point)
        if points.count > BusTrackQueue.maxHeld { points.removeFirst(points.count - BusTrackQueue.maxHeld) }
        return true
    }

    /// The next batch: the oldest points, at most `maxBatch`.
    func batch() -> [BusTrackPoint] {
        Array(points.prefix(BusTrackQueue.maxBatch))
    }

    /// The server has everything up to this moment.
    mutating func removeSent(upTo at: Int64) {
        points.removeAll { $0.at <= at }
    }

    /// Forgets points older than `maxAgeMs` before `now` (milliseconds since 1970).
    mutating func dropStale(now: Int64) {
        points.removeAll { now - $0.at > BusTrackQueue.maxAgeMs }
    }

    mutating func removeAll() {
        points.removeAll()
    }
}

/// Where the unsent points and the trip being followed are kept so a phone that was closed (by the system, never by the person's swipe) can carry on.
enum BusTrackStore {
    /// The trip the phone is recording; empty when none. Deleted when the trip is closed or the person signs out.
    static let tripKey = "khotwa.bus.track.trip"

    static var url: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent("bus-track-queue.json")
    }

    /// The saved queue, or nil when there is none or it is not one this app could have made.
    static func load(from url: URL = BusTrackStore.url) -> BusTrackQueue? {
        guard let data = try? Data(contentsOf: url), let queue = try? JSONDecoder().decode(BusTrackQueue.self, from: data), !queue.tripId.isEmpty else { return nil }
        return queue
    }

    /// Writes the queue, or deletes the file when there is nothing to keep. The file is not backed up and opens once the phone has been unlocked after a restart (so a locked
    /// phone in a driver's pocket can still write).
    static func save(_ queue: BusTrackQueue?, to url: URL = BusTrackStore.url) {
        guard let queue = queue, !queue.isEmpty else {
            try? FileManager.default.removeItem(at: url)
            return
        }
        guard let data = try? JSONEncoder().encode(queue) else { return }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var target = url
        try? target.setResourceValues(values)
    }
}
