import XCTest
@testable import Khotwa

/// The driver's phone records the bus's path second by second (docs/SCHOOL-BUS.md, «The path, second by second»): what is kept, what is left out, how a batch is made, how the
/// points survive a closed app, and what the step sends and is answered.
final class BusTrackTests: XCTestCase {
    private func point(_ at: Int64, accuracy: Double = 5, lat: Double = 24.7136, lng: Double = 46.6753) -> BusTrackPoint {
        BusTrackPoint(at: at, lat: lat, lng: lng, speed: 11.5, heading: 90, accuracy: accuracy)
    }

    func testAPointIsSixNumbersInTheServersOrder() {
        XCTAssertEqual(point(1_766_982_000_000).row, [1_766_982_000_000, 24.7136, 46.6753, 11.5, 90, 5])
        XCTAssertEqual(BusTrackPoint(at: 1000, lat: 1, lng: 2, speed: -1, heading: -1, accuracy: 8).row, [1000, 1, 2, -1, -1, 8], "what the phone does not know is -1")
    }

    func testTheNumbersAreTheServers() {
        XCTAssertEqual(BusTrackQueue.maxBatch, 400)
        XCTAssertEqual(BusTrackQueue.minGapMs, 900)
        XCTAssertEqual(BusTrackQueue.maxAccuracyM, 150)
        XCTAssertEqual(BusTrackQueue.maxHeld, 7200)
    }

    func testPointsSoonerThanTheMinimumGapAreTheSamePointAndOrderIsKept() {
        var queue = BusTrackQueue(tripId: "t1")
        XCTAssertTrue(queue.add(point(10_000)))
        XCTAssertFalse(queue.add(point(10_500)), "half a second later is the same point")
        XCTAssertFalse(queue.add(point(10_899)))
        XCTAssertTrue(queue.add(point(10_900)))
        XCTAssertFalse(queue.add(point(9_000)), "an earlier point is not added after a later one")
        XCTAssertEqual(queue.points.map { $0.at }, [10_000, 10_900])
    }

    func testAPointLessSureThan150MetresOrNotAPlaceIsLeftOut() {
        var queue = BusTrackQueue(tripId: "t1")
        XCTAssertFalse(queue.add(point(1_000, accuracy: 150.5)))
        XCTAssertFalse(queue.add(point(2_000, accuracy: -1)), "a negative accuracy is the phone saying it has no fix")
        XCTAssertFalse(queue.add(point(3_000, lat: 91)))
        XCTAssertFalse(queue.add(point(4_000, lng: .nan)))
        XCTAssertFalse(queue.add(point(5_000, lat: .infinity)))
        XCTAssertTrue(queue.add(point(6_000, accuracy: 150)))
        XCTAssertEqual(queue.count, 1)
    }

    func testABatchIsTheOldestFourHundredAndWhatWasSentIsRemoved() {
        var queue = BusTrackQueue(tripId: "t1")
        for second in 0..<1000 { queue.add(point(Int64(second) * 1000)) }
        XCTAssertEqual(queue.count, 1000)
        let batch = queue.batch()
        XCTAssertEqual(batch.count, 400)
        XCTAssertEqual(batch.first?.at, 0)
        XCTAssertEqual(batch.last?.at, 399_000)
        queue.removeSent(upTo: batch.last!.at)
        XCTAssertEqual(queue.count, 600)
        XCTAssertEqual(queue.points.first?.at, 400_000, "the points after the batch are still there")
    }

    func testTwoHoursAreKeptAndTheOldestAreDroppedBeyondThat() {
        var queue = BusTrackQueue(tripId: "t1")
        for second in 0..<7300 { queue.add(point(Int64(second) * 1000)) }
        XCTAssertEqual(queue.count, 7200)
        XCTAssertEqual(queue.points.first?.at, 100_000)
        XCTAssertEqual(queue.points.last?.at, 7_299_000)
    }

    func testPointsOlderThanThreeHoursAreForgotten() {
        var queue = BusTrackQueue(tripId: "t1")
        let now: Int64 = 100_000_000
        queue.add(point(now - 4 * 3_600_000))
        queue.add(point(now - 2 * 3_600_000))
        queue.add(point(now - 1000))
        queue.dropStale(now: now)
        XCTAssertEqual(queue.count, 2)
    }

    func testTheQueueSurvivesAClosedAppAndAnEmptyOneDeletesTheFile() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("bus-track-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: url) }
        var queue = BusTrackQueue(tripId: "trip-9")
        for second in 0..<5 { queue.add(point(Int64(second) * 1000)) }
        BusTrackStore.save(queue, to: url)
        let back = try XCTUnwrap(BusTrackStore.load(from: url))
        XCTAssertEqual(back, queue)
        XCTAssertEqual(back.tripId, "trip-9")
        queue.removeAll()
        BusTrackStore.save(queue, to: url)
        XCTAssertFalse(FileManager.default.fileExists(atPath: url.path), "nothing is kept on the phone once everything was sent")
        XCTAssertNil(BusTrackStore.load(from: url))
    }

    func testAFileThatIsNotAQueueIsNotRead() throws {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("bus-track-\(UUID().uuidString).json")
        defer { try? FileManager.default.removeItem(at: url) }
        try Data("not json".utf8).write(to: url)
        XCTAssertNil(BusTrackStore.load(from: url))
        let noTrip = try JSONEncoder().encode(BusTrackQueue(tripId: ""))
        try noTrip.write(to: url)
        XCTAssertNil(BusTrackStore.load(from: url), "a queue with no trip cannot be sent anywhere")
    }

    func testTheTrackStepSendsItsRowsAndOnlyThose() throws {
        var queue = BusTrackQueue(tripId: "t1")
        queue.add(point(1_000))
        queue.add(point(2_000))
        let data = try JSONEncoder().encode(BusCall(op: "track", tripId: "t1", points: queue.batch().map { $0.row }))
        let sent = (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
        XCTAssertEqual(Set(sent.keys), ["op", "tripId", "points"])
        let rows = try XCTUnwrap(sent["points"] as? [[Double]])
        XCTAssertEqual(rows.count, 2)
        XCTAssertEqual(rows[0], [1_000, 24.7136, 46.6753, 11.5, 90, 5])
        XCTAssertEqual(rows[0].count, 6)
    }

    func testTheTrackAnswerSaysHowManyPointsWereNewAndWhetherTheTripIsStillOpen() throws {
        let open = try JSONDecoder().decode(BusTracked.self, from: Data(#"{"ok":true,"kept":12,"live":true}"#.utf8))
        XCTAssertEqual(open.kept, 12)
        XCTAssertEqual(open.live, true)
        let closed = try JSONDecoder().decode(BusTracked.self, from: Data(#"{"ok":true,"kept":3,"live":false}"#.utf8))
        XCTAssertEqual(closed.live, false)
        let none = try JSONDecoder().decode(BusTracked.self, from: Data(#"{"ok":true,"kept":0,"live":true}"#.utf8))
        XCTAssertEqual(none.kept, 0, "a batch that was all repeats is still a good answer")
    }
}
