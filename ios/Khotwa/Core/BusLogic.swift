import Foundation

// The school bus screens' own logic, with no network and no screen (docs/SCHOOL-BUS.md): the words for each state, how a trip's children sit under
// their stops, and the queue of scans a phone keeps when it has no signal. The website has the same rules in lib/bus-client.ts.

enum BusText {
    static func status(_ status: String, _ lang: LanguageStore) -> String {
        switch status {
        case "on_bus": return lang.t("في الحافلة", "On the bus")
        case "off": return lang.t("نزل", "Got off")
        case "skipped": return lang.t("لا يركب اليوم", "Not riding today")
        default: return lang.t("لم يصعد بعد", "Not on yet")
        }
    }

    static func tone(_ status: String) -> Tone {
        switch status {
        case "on_bus": return .green
        case "off": return .blue
        case "skipped": return .amber
        default: return .slate
        }
    }

    static func direction(_ direction: String, _ lang: LanguageStore) -> String {
        direction == "from_school" ? lang.t("عودة من المدرسة", "From school") : lang.t("ذهاب إلى المدرسة", "To school")
    }

    static func kind(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "owner": return lang.t("صاحب النقل المدرسي", "School transport owner")
        case "operator": return lang.t("مدير العمليات", "Operations manager")
        case "driver": return lang.t("سائق", "Driver")
        case "escort": return lang.t("مرافق", "Escort")
        default: return kind
        }
    }

    /// Why a trip is not ready to close, in words a driver acts on.
    static func closeProblem(_ code: String, _ lang: LanguageStore) -> String {
        switch code {
        case "still_on_bus": return lang.t("لا يزال في الحافلة", "Still on the bus")
        case "unaccounted": return lang.t("لم يُمسح ولم يُسجَّل غيابه", "Not scanned and not marked absent")
        case "no_rear_check": return lang.t("لم تمسح ملصق مؤخرة الحافلة بعد", "You have not scanned the sticker behind the bus yet")
        case "rear_check_old": return lang.t("تغيّر شيء بعد مسح ملصق المؤخرة. امسحه من جديد", "Something changed after the sticker was scanned. Scan it again")
        default: return code
        }
    }

    /// A child the system expects to have used his card by now.
    static func due(_ need: String, _ lang: LanguageStore) -> String {
        need == "alight"
            ? lang.t("لا يزال في الحافلة عند محطته، نبّهه لينزل", "Still on the bus at his stop. Remind him to get off")
            : lang.t("لم يمسح بطاقته بعد، نبّهه ليصعد", "Has not used the card yet. Remind him to board")
    }

    static func alert(_ kind: String, _ lang: LanguageStore) -> String {
        switch kind {
        case "left_on_bus": return lang.t("طالب لا يزال في الحافلة عند محاولة إغلاق الرحلة", "A child is still on the bus when the trip was about to close")
        case "unaccounted": return lang.t("طالب لم يُمسح ولم يُسجَّل غيابه عند محاولة إغلاق الرحلة", "A child was neither scanned nor marked absent when the trip was about to close")
        case "unexpected_rider": return lang.t("طالب صعد في حافلة ليست حافلته", "A child boarded a bus that is not his")
        case "no_rear_check": return lang.t("لم يُمسح ملصق مؤخرة الحافلة بعد آخر صعود أو نزول", "The sticker behind the bus was not scanned after the last boarding or leaving")
        case "breakdown": return lang.t("تعطّلت الحافلة أثناء الرحلة", "The bus broke down during the trip")
        case "off_school": return lang.t("طالب سُجّل نزوله والحافلة بعيدة عن المدرسة", "A child was marked as off the bus while the bus was far from the school")
        default: return kind
        }
    }

    /// «His own route: bus / route», or that he has none, for a child on a bus that is not his.
    static func wrongBusRoutes(_ item: BusWrongBus, _ lang: LanguageStore) -> String {
        if item.routes.isEmpty { return lang.t("ليس له مسار مسجّل.", "He has no route on record.") }
        let list = item.routes.map { $0.busName + " / " + $0.routeName }.joined(separator: lang.t("، ", ", "))
        return lang.t("مساره الصحيح: ", "His own route: ") + list
    }

    static func firstName(_ name: String) -> String {
        name.trimmed.split(whereSeparator: { $0 == " " || $0 == "\n" || $0 == "\t" }).first.map(String.init) ?? ""
    }

    /// The line the driver sees for one row of the trip, and after a scan.
    static func line(kind: String, name: String, stop: String, _ lang: LanguageStore) -> String {
        let who = firstName(name).isEmpty ? name : firstName(name)
        let place = stop.isEmpty ? "" : lang.t(" عند ", " at ") + stop
        switch kind {
        case "board": return lang.t("صعد ", "") + who + lang.t("", " got on") + place
        case "alight": return lang.t("نزل ", "") + who + lang.t("", " got off") + place
        case "skip": return who + lang.t(" لا يركب اليوم", " is not riding today")
        default: return lang.t("أُلغي تسجيل ", "A row for ") + who + lang.t("", " was taken back")
        }
    }

    /// What is added after a parent's line: how the row was made, and what the system found about where the bus was when he got off.
    static func lineExtra(_ line: ParentBusLine, _ lang: LanguageStore) -> String {
        var text = ""
        if line.wrong == true { return lang.t(" • حافلة ليست حافلته", " • not his bus") }
        if line.byCard == true { text += lang.t(" • بمسح بطاقته", " • card scanned") }
        switch line.placeCheck ?? "" {
        case "school": text += lang.t(" • تأكّد النظام: نزل عند المدرسة", " • confirmed: got off at the school")
        case "stop": text += lang.t(" • تأكّد النظام: عند نقطة نزوله", " • confirmed: at his stop")
        case "far": text += lang.t(" • نزل والحافلة ليست عند المدرسة", " • got off while the bus was not at the school")
        default: break
        }
        return text
    }

    /// The one line a parent reads above the map: the bus broke down, is about to arrive, is in his neighbourhood, is late, or when it is expected.
    static func liveStatus(_ live: ParentBusLive, _ lang: LanguageStore) -> (text: String, tone: Tone)? {
        if live.brokenDown == true { return (lang.t("تعطّلت الحافلة، وجارٍ إرسال حافلة بديلة.", "The bus broke down; a replacement is on its way."), .red) }
        if live.nearBy == "door" { return (lang.t("الحافلة ستصل بعد نحو 30 ثانية.", "The bus will be there in about 30 seconds."), .green) }
        if live.nearBy == "neighbourhood" { return (lang.t("الحافلة في حيّكم الآن.", "The bus is in your neighbourhood now."), .green) }
        guard let minutes = live.expectedInMin else { return nil }
        let late = (live.lateByMin ?? 0) >= 10
        let text = lang.t("الوصول المتوقع بعد نحو \(minutes) دقيقة.", "Expected in about \(minutes) minutes.")
        return (text, late ? .amber : .blue)
    }

    static func scanLine(_ answer: BusWritten, _ lang: LanguageStore) -> String {
        if answer.wrongBus != nil {
            let who = firstName(answer.event.studentName).isEmpty ? answer.event.studentName : firstName(answer.event.studentName)
            return who + lang.t(": هذا الطالب ليس من مسارك", ": this child is not on your route")
        }
        let text = line(kind: answer.event.kind, name: answer.event.studentName, stop: answer.event.stopName, lang)
        return answer.duplicate ? lang.t("سُجّل قبل لحظات: ", "Already recorded: ") + text : text
    }

    /// «07:25» in Riyadh time.
    static func clock(_ iso: String) -> String {
        DateText.clock(fromISO: iso)
    }

    /// The server's reason codes in words; the words of the person (after the colon) are kept as written.
    static func reason(_ stored: String, _ lang: LanguageStore) -> String {
        guard let split = stored.range(of: ": ") else { return BusReasons.label(stored, lang) }
        let code = String(stored[stored.startIndex..<split.lowerBound])
        let note = String(stored[split.upperBound...])
        return BusReasons.label(code, lang) + ": " + note
    }

    static func parentState(_ state: String, _ lang: LanguageStore) -> String {
        switch state {
        case "on_bus": return lang.t("في الحافلة الآن", "On the bus now")
        case "off": return lang.t("نزل من الحافلة", "Got off the bus")
        case "not_riding": return lang.t("لا يركب اليوم", "Not riding today")
        case "waiting": return lang.t("لم يصعد الحافلة بعد", "Not on the bus yet")
        default: return lang.t("لا رحلات اليوم", "No trips today")
        }
    }

    static func parentTone(_ state: String) -> Tone {
        switch state {
        case "on_bus": return .green
        case "off": return .blue
        case "not_riding": return .amber
        default: return .slate
        }
    }

    /// «5 min ago»: how long ago a position was sent (lib/bus-places.ts agoText says the same).
    static func ago(_ seconds: Int, _ lang: LanguageStore) -> String {
        if seconds < 15 { return lang.t("الآن", "now") }
        if seconds < 90 { return lang.t("قبل \(seconds) ث", "\(seconds) s ago") }
        let minutes = Int((Double(seconds) / 60).rounded())
        return lang.t("قبل \(minutes) د", "\(minutes) min ago")
    }

    /// What a refused step says, in the language chosen. The server's own Arabic sentence is shown in Arabic; in English the reason code is told in English.
    static func problem(_ code: String?, serverText: String?, _ lang: LanguageStore) -> String? {
        if lang.language.isArabic { return serverText }
        guard let code = code else { return nil }
        switch code {
        case "not_found": return "Not found."
        case "not_allowed": return "This account may not do that."
        case "busy": return "This could not be done right now. Try again in a moment."
        case "bad_input": return "Some of the information is not right."
        case "name": return "The name is too short or too long."
        case "limit": return "The highest number allowed has been reached."
        case "duplicate": return "One with the same name already exists."
        case "inactive": return "The bus or the route is switched off."
        case "not_crew": return "This bus is not one of yours."
        case "trip_closed": return "The trip is closed."
        case "trip_done": return "This route's trip for today is already done."
        case "bus_busy": return "The bus has another trip open."
        case "no_open_trip": return "There is no open trip for this bus."
        case "phone_scan_off": return "This bus reads the children with fixed readers, so a scan on the phone is not recorded. Use boarding or leaving by hand if a reader breaks."
        case "reader_scan_off": return "This bus reads the children with the driver's phone, so a fixed reader is not recorded."
        case "not_today": return "This is not today's trip."
        case "bad_code": return "The code is not valid."
        case "other_school": return "The code belongs to another school."
        case "card_revoked": return "This card was cancelled."
        case "wrong_bus": return "The sticker belongs to another bus."
        case "already_on_bus": return "The child is already on the bus."
        case "already_off": return "The child has already got off."
        case "no_student": return "The child is not in the school."
        case "reason": return "Choose the reason."
        case "note": return "Write a note of at least three letters."
        case "cannot_void": return "This row cannot be taken back."
        case "too_fast": return "Too many requests. Try again in a moment."
        case "cannot_close": return "The trip cannot be closed before its conditions are met."
        case "no_consent": return "The parent's agreement is needed to save the place."
        case "bad_place": return "The place is not valid. Choose it on the map inside Saudi Arabia."
        default: return serverText
        }
    }
}

enum BusReasons {
    static let manual = ["card_forgotten", "card_damaged", "device_down", "other"]
    static let skip = ["absent", "with_parent", "other"]
    static let void = ["wrong_child", "double_scan", "wrong_bus", "other"]
    /// A note is needed with «other», at least this long and at most this long.
    static let noteMin = 3
    static let noteMax = 120

    static func label(_ code: String, _ lang: LanguageStore) -> String {
        switch code {
        case "card_forgotten": return lang.t("نسي البطاقة", "Forgot the card")
        case "card_damaged": return lang.t("البطاقة تالفة", "Card damaged")
        case "device_down": return lang.t("عطل في الجهاز أو الكاميرا", "Reader or camera not working")
        case "absent": return lang.t("لم يحضر", "Did not come")
        case "with_parent": return lang.t("مع ولي الأمر", "With the parent")
        case "wrong_child": return lang.t("مسح طالب خطأ", "Wrong child scanned")
        case "double_scan": return lang.t("مسح مكرر", "Scanned twice")
        case "wrong_bus": return lang.t("أُنزل لأنه في الباص الخطأ", "Taken off: the wrong bus")
        case "other": return lang.t("سبب آخر", "Other")
        default: return code
        }
    }

    /// True when the choice can be sent: a code from the list, and a note of enough letters when it is «other».
    static func ready(code: String, note: String, among list: [String]) -> Bool {
        guard list.contains(code) else { return false }
        return code != "other" || note.trimmed.count >= noteMin
    }
}

// MARK: The children of a trip, by stop

struct BusStopGroup: Identifiable, Equatable {
    /// The stop's id; "" for children whose stop is no longer on the trip; "#extras" for children scanned who are not on the list.
    let id: String
    let name: String
    let arrivedAt: String
    let riders: [BusTripRider]
}

enum BusGroups {
    /// The trip's children under the stop where they board (or, on the way home, leave), in the order of the route; a child who is not on the list comes last
    /// in a group of his own. A child whose stop is no longer on the trip is shown too, never dropped.
    static func byStop(_ trip: BusTrip) -> [BusStopGroup] {
        let known = Set(trip.stops.map { $0.id })
        var groups: [BusStopGroup] = trip.stops.map { stop in
            BusStopGroup(id: stop.id, name: stop.name, arrivedAt: stop.arrivedAt, riders: trip.riders.filter { $0.onList && $0.stopId == stop.id })
        }
        let loose = trip.riders.filter { $0.onList && !known.contains($0.stopId) }
        if !loose.isEmpty { groups.append(BusStopGroup(id: "", name: "", arrivedAt: "", riders: loose)) }
        let extras = trip.riders.filter { !$0.onList }
        if !extras.isEmpty { groups.append(BusStopGroup(id: "#extras", name: "", arrivedAt: "", riders: extras)) }
        return groups
    }

    /// The next stop the bus has not reached yet; nil when it has reached them all.
    static func nextStop(_ trip: BusTrip) -> BusTripStop? {
        trip.stops.first(where: { $0.arrivedAt.isEmpty })
    }

    /// The children the driver has still to account for: not on yet, among those on the list.
    static func waiting(_ trip: BusTrip) -> [BusTripRider] {
        trip.riders.filter { $0.onList && $0.status == "pending" }
    }
}

// MARK: Scans kept on the phone when there is no signal

struct BusQueuedScan: Codable, Equatable {
    let requestId: String
    let tripId: String
    let code: String
    let wish: String
    let stopId: String
    let deviceAt: String
}

enum BusQueue {
    static let key = "khotwa.bus-queue"
    /// How many scans a phone keeps, and how long. The server believes a time at most a day old, so an older scan is not worth sending as if it were fresh.
    static let limit = 150
    static let maxAge: TimeInterval = 24 * 3600

    static func validRequestId(_ text: String) -> Bool {
        guard (8...64).contains(text.count) else { return false }
        return text.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
    }

    /// The saved list, with whatever is not a scan this app could have made left out.
    static func read(_ data: Data?) -> [BusQueuedScan] {
        guard let data = data, let list = try? JSONDecoder().decode([BusQueuedScan].self, from: data) else { return [] }
        var seen = Set<String>()
        var out: [BusQueuedScan] = []
        for scan in list {
            guard validRequestId(scan.requestId), !seen.contains(scan.requestId) else { continue }
            guard !scan.tripId.isEmpty, !scan.code.isEmpty, scan.code.count <= 300 else { continue }
            guard ["board", "alight", "toggle"].contains(scan.wish), DateText.instant(fromISO: scan.deviceAt) != nil else { continue }
            seen.insert(scan.requestId)
            out.append(scan)
        }
        return Array(out.suffix(limit))
    }

    static func add(_ scan: BusQueuedScan, to list: [BusQueuedScan]) -> [BusQueuedScan] {
        guard !list.contains(where: { $0.requestId == scan.requestId }) else { return list }
        return Array((list + [scan]).suffix(limit))
    }

    static func drop(_ requestId: String, from list: [BusQueuedScan]) -> [BusQueuedScan] {
        list.filter { $0.requestId != requestId }
    }

    /// Scans a day old or older are separated: they are told to the person, not sent as if they were fresh.
    static func split(_ list: [BusQueuedScan], now: Date) -> (fresh: [BusQueuedScan], stale: [BusQueuedScan]) {
        var fresh: [BusQueuedScan] = []
        var stale: [BusQueuedScan] = []
        for scan in list {
            if let at = DateText.instant(fromISO: scan.deviceAt), now.timeIntervalSince(at) <= maxAge { fresh.append(scan) } else { stale.append(scan) }
        }
        return (fresh, stale)
    }

    static func load(_ defaults: UserDefaults = .standard) -> [BusQueuedScan] {
        read(defaults.data(forKey: key))
    }

    static func save(_ list: [BusQueuedScan], _ defaults: UserDefaults = .standard) {
        if list.isEmpty {
            defaults.removeObject(forKey: key)
        } else if let data = try? JSONEncoder().encode(list) {
            defaults.set(data, forKey: key)
        }
    }

    /// A fresh id for one step: the server answers the same id twice with the same row, so a step sent again after a lost answer is not written twice.
    static func newRequestId() -> String {
        UUID().uuidString.lowercased()
    }
}
