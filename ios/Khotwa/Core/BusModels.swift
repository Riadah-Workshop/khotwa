import Foundation

// The school bus («النقل المدرسي»), as the server sends it (docs/SCHOOL-BUS.md): the day of a driver, an escort or the operator, one trip with
// who is on the bus, what a scan answers, what Student Affairs and a parent see. Field for field; scripts/test-ios-app.mjs checks each one
// against the routes. Everything the app only sends is a plain Encodable at the end of the file.

// MARK: Where a child is picked up, and where a bus is now (docs/SCHOOL-BUS.md, «Live position, pick-up places and absences»)

/// The place a parent put on the map for his child. Only the operator and the crew of the child's own bus (and the parent) are sent it.
struct BusPlace: Decodable, Equatable {
    let lat: Double
    let lng: Double
    let label: String
}

/// Where a bus was at its last point, and how long ago: a position older than two minutes is `stale` and is shown as «not updating».
struct BusLivePosition: Decodable, Equatable {
    let lat: Double
    let lng: Double
    let speedKmh: Double?
    let at: String
    let ageSec: Int
    let stale: Bool
}

/// An open trip with where its bus is (nil until the driver's phone sends the first point).
struct BusLiveTrip: Decodable, Equatable, Identifiable {
    let tripId: String
    let busId: String
    let busName: String
    let routeName: String
    let direction: String
    let startedAt: String
    let position: BusLivePosition?

    var id: String { tripId }
}

struct BusLiveAnswer: Decodable, Equatable {
    let live: [BusLiveTrip]
}

/// A child who will not ride today or on the next school day because his parent sent an absence excuse: the days only, never the reason.
struct BusAbsenceRow: Decodable, Equatable, Identifiable {
    let studentId: String
    let name: String
    let busName: String
    let routeName: String
    let direction: String
    let stopName: String
    let days: [String]

    var id: String { studentId + "|" + routeName + "|" + direction }
}

struct BusAbsences: Decodable, Equatable {
    let today: String
    let next: String
    let list: [BusAbsenceRow]
}

/// GET /api/bus-school?absences=1
struct BusSchoolAbsences: Decodable, Equatable {
    let today: String
    let next: String
    let absences: [BusAbsenceRow]
}

// MARK: The day of bus staff (GET /api/bus)

struct BusMe: Decodable, Equatable {
    let name: String
    let kind: String
    let kindLabel: String
    let runsTrips: Bool

    /// The owner of the school transport has the office's screens like the operations manager (the website has the rest of his powers).
    var isOperator: Bool { kind == "operator" || kind == "owner" }
}

struct BusStopInfo: Decodable, Equatable, Identifiable {
    let id: String
    let seq: Int
    let name: String
    let plannedTime: String
    let lat: Double?
    let lng: Double?
    let riders: Int
}

struct BusRiderInfo: Decodable, Equatable, Identifiable {
    let id: String
    let studentId: String
    let name: String
    let grade: String
    let classroom: String
    let stopId: String
    let home: BusPlace?
}

/// The trip of today on a route, when there is one.
struct BusTripRef: Decodable, Equatable {
    let id: String
    let status: String
    let startedAt: String
    let closedAt: String

    var isOpen: Bool { status == "open" }
}

struct BusRouteInfo: Decodable, Equatable, Identifiable {
    let id: String
    let name: String
    let direction: String
    let plannedStart: String
    let active: Bool
    let stops: [BusStopInfo]
    let riders: [BusRiderInfo]
    let trip: BusTripRef?
}

struct BusCrewRef: Decodable, Equatable {
    let accountId: String
    let name: String
    let kind: String
}

struct BusInfo: Decodable, Equatable, Identifiable {
    let id: String
    let name: String
    let plate: String
    let capacity: Int
    let active: Bool
    let rearVersion: Int
    let crew: [BusCrewRef]
    let routes: [BusRouteInfo]
}

struct BusAlert: Decodable, Equatable, Identifiable {
    let id: String
    let tripId: String
    let kind: String
    let studentId: String
    let studentName: String
    let detail: String
    let createdAt: String
    let resolvedAt: String
    let resolvedByName: String
    let resolution: String
}

struct BusHomeData: Decodable, Equatable {
    let me: BusMe
    let school: String
    let day: String
    let now: String
    let buses: [BusInfo]
    let alerts: [BusAlert]
    let absences: BusAbsences?
}

// MARK: One trip (GET /api/bus?trip=)

struct BusTripStop: Decodable, Equatable, Identifiable {
    let id: String
    let seq: Int
    let name: String
    let arrivedAt: String
    let riders: Int
    let lat: Double?
    let lng: Double?
}

struct BusTripRider: Decodable, Equatable, Identifiable {
    let studentId: String
    let name: String
    let grade: String
    let classroom: String
    let stopId: String
    let status: String
    let lastAt: String
    let method: String
    let flags: [String]
    let onList: Bool

    var id: String { studentId }
}

struct BusCounts: Decodable, Equatable {
    let riders: Int
    let pending: Int
    let onBus: Int
    let off: Int
    let skipped: Int
    let extras: Int
}

struct BusDue: Decodable, Equatable, Identifiable {
    let studentId: String
    let name: String
    let stopId: String
    let stopName: String
    let need: String
    let since: String

    var id: String { studentId + need }
}

struct BusStudentRef: Decodable, Equatable, Identifiable {
    let studentId: String
    let name: String

    var id: String { studentId }
}

/// Why the trip cannot be closed yet, and which children it is about.
struct BusCloseProblem: Decodable, Equatable, Identifiable {
    let code: String
    let students: [BusStudentRef]

    var id: String { code }
}

struct BusLogRow: Decodable, Equatable, Identifiable {
    let id: String
    let kind: String
    let studentId: String
    let studentName: String
    let stopName: String
    let method: String
    let reason: String
    let flags: [String]
    let at: String
    let actorName: String
    let voided: Bool
}

/// A child who showed his card on a bus that is not his, and the bus and route he does ride (the ones of this trip's direction first).
struct BusWrongBus: Decodable, Equatable, Identifiable {
    let eventId: String
    let studentId: String
    let studentName: String
    let routes: [BusWrongRoute]

    var id: String { eventId }
}

struct BusWrongRoute: Decodable, Equatable, Identifiable {
    let busName: String
    let routeName: String
    let direction: String

    var id: String { busName + "/" + routeName + "/" + direction }
}

struct BusTrip: Decodable, Equatable, Identifiable {
    let id: String
    let busId: String
    let busName: String
    let routeId: String
    let routeName: String
    let direction: String
    let date: String
    let status: String
    let startedAt: String
    let startedByName: String
    let rearCheckAt: String
    let closedAt: String
    let closedByName: String
    let stops: [BusTripStop]
    let riders: [BusTripRider]
    let counts: BusCounts
    let due: [BusDue]
    let problems: [BusCloseProblem]
    let log: [BusLogRow]
    /// True while the trip is open and no child is still waiting: every child is on the bus, got off, or is not riding.
    let allAccounted: Bool?
    /// Children on this bus who are not on its list and still on it: the driver is asked to take each off. Missing in an older server's answer.
    let wrong: [BusWrongBus]?
    /// When the crew pressed the breakdown button (empty or missing: the bus has not broken down), and who pressed it.
    let breakdownAt: String?
    let breakdownByName: String?
    /// Who reads the children on this bus: "phone" (the driver's phone) or "readers" (readers fixed in the bus). Missing in an older server's answer: the phone.
    let readBy: String?

    var readsWithReaders: Bool { readBy == "readers" }
    var wrongList: [BusWrongBus] { wrong ?? [] }
    var isBrokenDown: Bool { !(breakdownAt ?? "").isEmpty }
    var isOpen: Bool { status == "open" }
    var isAllAccounted: Bool { allAccounted == true }
}

// MARK: What the steps answer

struct BusTripAnswer: Decodable, Equatable {
    let trip: BusTrip?
    /// The places of the children still to be picked up, by child (only for the crew and the operator, only while the trip is open).
    let homes: [String: BusPlace]?
}

/// A row that was written (a scan, a hand entry, a «not riding», a taken-back row), and the trip as it now stands.
struct BusEvent: Decodable, Equatable {
    let id: String
    let kind: String
    let studentId: String
    let studentName: String
    let stopId: String
    let stopName: String
    let method: String
    let reason: String
    let flags: [String]
    let occurredAt: String
    let actorName: String
}

struct BusWritten: Decodable, Equatable {
    let ok: Bool
    let duplicate: Bool
    let event: BusEvent
    let trip: BusTrip?
    /// Set when the card was shown on a bus that is not the child's: who he is and where he belongs.
    let wrongBus: BusWrongBus?
}

/// What the breakdown step answers.
struct BusBreakdownDone: Decodable, Equatable {
    let ok: Bool
    let trip: BusTrip?
}

struct BusStarted: Decodable, Equatable {
    let ok: Bool
    let created: Bool
    let trip: BusTrip?
}

struct BusArrived: Decodable, Equatable {
    let ok: Bool
    let arrivedAt: String
    let trip: BusTrip?
}

struct BusRearDone: Decodable, Equatable {
    let ok: Bool
    let at: String
    let trip: BusTrip?
}

struct BusClosed: Decodable, Equatable {
    let ok: Bool
    let trip: BusTrip?
}

struct BusDone: Decodable, Equatable {
    let ok: Bool
}

/// A child found by name inside an open trip (a few letters, a few results).
struct BusStudent: Decodable, Equatable, Identifiable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
}

struct BusFound: Decodable, Equatable {
    let students: [BusStudent]
}

struct BusRiderSaved: Decodable, Equatable {
    let ok: Bool
    let id: String?
}

struct BusStopSaved: Decodable, Equatable {
    let ok: Bool
    let id: String?
}

// MARK: Student Affairs (GET /api/bus-school)

struct BusTripLine: Decodable, Equatable, Identifiable {
    let id: String
    let busName: String
    let routeName: String
    let direction: String
    let status: String
    let startedAt: String
    let startedByName: String
    let closedAt: String
    let boarded: Int
    let onBus: Int
    let pending: Int
    let skipped: Int
    let riders: Int
    let problems: [String]

    var isOpen: Bool { status == "open" }
}

struct BusSchoolDay: Decodable, Equatable {
    let day: String
    let today: String
    let trips: [BusTripLine]
    let alerts: [BusAlert]
}

/// One row of what the bus kept about a child.
struct BusHistoryRow: Decodable, Equatable, Identifiable {
    let id: String
    let day: String
    let busName: String
    let routeName: String
    let direction: String
    let kind: String
    let at: String
    let stopName: String
    let method: String
    let reason: String
    let flags: [String]
    let actorName: String
    let voided: Bool
}

struct BusHistory: Decodable, Equatable {
    let student: BusStudent
    let history: [BusHistoryRow]
}

// MARK: A parent (GET /api/parent/bus)

struct ParentBusAssignment: Decodable, Equatable {
    let routeName: String
    let direction: String
    let busName: String
    let plate: String
    let stopName: String
    let plannedTime: String
}

struct ParentBusLine: Decodable, Equatable {
    let kind: String
    let at: String
    let clock: String
    let busName: String
    let stopName: String
    /// The card was shown on a bus that is not his.
    let wrong: Bool?
    /// The card was read (not written by hand).
    let byCard: Bool?
    /// What the system found about where the bus was when he got off: "school", "stop" or "far".
    let placeCheck: String?
}

struct ParentBusToday: Decodable, Equatable {
    let state: String
    let lines: [ParentBusLine]
}

/// Where the bus is, shown only while the child's own trip is open and he is waiting for it or on it.
struct ParentBusLive: Decodable, Equatable {
    let direction: String
    let busName: String
    let position: BusLivePosition?
    /// About how many minutes until the bus is at his stop, how late it is, whether it broke down, and whether it is near ("neighbourhood" or "door"): all optional, the server may leave them out.
    let expectedInMin: Int?
    let lateByMin: Int?
    let brokenDown: Bool?
    let nearBy: String?
}

struct ParentBusInfo: Decodable, Equatable {
    let studentId: String
    let assignments: [ParentBusAssignment]
    let today: ParentBusToday
    let live: ParentBusLive?
}

struct ParentBusChild: Decodable, Equatable, Identifiable {
    let id: String
    let name: String
    let grade: String
    let classroom: String
    let bus: ParentBusInfo
    let cardCode: String
    let home: BusPlace?
}

struct ParentBusSchool: Decodable, Equatable, Identifiable {
    let id: String
    let name: String
    let children: [ParentBusChild]
}

struct ParentBusAnswer: Decodable, Equatable {
    let day: String
    let schools: [ParentBusSchool]
}

// MARK: What the app sends

/// Every step of a trip and the few setting-up steps a driver may take is one of these: the operation, and only the fields it needs
/// (a field left out is not sent).
struct BusCall: Encodable {
    var op: String
    var tripId: String? = nil
    var routeId: String? = nil
    var stopId: String? = nil
    var studentId: String? = nil
    var eventId: String? = nil
    var requestId: String? = nil
    var code: String? = nil
    var wish: String? = nil
    var reason: String? = nil
    var note: String? = nil
    var q: String? = nil
    var deviceAt: String? = nil
    var name: String? = nil
    var alertId: String? = nil
    var resolution: String? = nil
    // The bus's position (op: "position"), sent by the driver's phone while a trip is open.
    var lat: Double? = nil
    var lng: Double? = nil
    var speed: Double? = nil
    var heading: Double? = nil
    var accuracy: Double? = nil
    var at: String? = nil
    // The path, second by second (op: "track"): up to 400 rows of `[milliseconds since 1970, latitude, longitude, speed, heading, accuracy]`, the last three -1 when unknown.
    var points: [[Double]]? = nil
}

/// What the position step answers.
struct BusPosted: Decodable, Equatable {
    let ok: Bool
    let kept: Bool?
}

/// What the track step answers: how many points were new, and whether the trip is still open (false once the server sees it closed: the phone stops recording).
struct BusTracked: Decodable, Equatable {
    let ok: Bool
    let kept: Int?
    let live: Bool?
}

/// A parent puts a child's pick-up place on the map, or takes it away (POST /api/parent/bus). The consent is sent in so many words: the server refuses a save without it.
struct ParentHomeCall: Encodable {
    var op: String
    var schoolId: String
    var studentId: String
    var lat: Double? = nil
    var lng: Double? = nil
    var label: String? = nil
    var consent: Bool? = nil
}
