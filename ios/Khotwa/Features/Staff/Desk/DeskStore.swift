import Foundation

/// What «مكتب اليوم» and «الحصاد» read besides the school's data: all the parents' messages with their history (`/api/messages?backup=1`), and the
/// trips and activities (`/api/school-work`) for the harvest.
@MainActor
final class DeskStore: RemoteStore {
    @Published private(set) var messages: DeskMessages?
    @Published private(set) var trips: [HarvestTrip] = []
    /// The messages could not be read, so the counts that depend on them are not known (the website shows «…» too).
    @Published private(set) var messagesFailed = false
    @Published private(set) var updated: Date?

    func loadMessages() async {
        let value = await run(asAction: false, { try await api.get(DeskMessages.self, "/api/messages", query: [URLQueryItem(name: "backup", value: "1")]) })
        if let value = value {
            messages = value
            messagesFailed = false
            updated = Date()
        } else {
            messagesFailed = true
        }
    }

    func loadTrips() async {
        if let value = await run(asAction: false, { try await api.get(HarvestTrips.self, "/api/school-work") }) { trips = value.trips }
    }

    /// Everything, quietly (the screen refreshes itself while it is open).
    func reload() async {
        await loadMessages()
        await loadTrips()
    }
}

/// The few fixed phrases the website's desk and harvest write into their lines, in the app's two languages. A kind of case goes through `CaseKinds`.
enum DeskWords {
    static func ui(_ lang: LanguageStore) -> (String) -> String {
        return { text in
            switch text {
            case "طالب من السجل": return lang.t(text, "A student on record")
            case "غياب اليوم": return lang.t(text, "Absent today")
            case "إجمالي الغياب: ": return lang.t(text, "Total absences: ")
            case "آخر غياب: ": return lang.t(text, "Last absence: ")
            case "كلمة تقدير إلى ": return lang.t(text, "A word of thanks to ")
            case "إغلاق متابعة ": return lang.t(text, "Closed the follow-up of ")
            case "معالجة رسالة ولي أمر": return lang.t(text, "Handled a parent's message")
            case "حصر ": return lang.t(text, "Attendance of ")
            case "إرسال إشعار حالة مؤكّد يدويًا": return lang.t(text, "Case notice confirmed sent")
            case "إرسال إشعار غياب مؤكّد يدويًا": return lang.t(text, "Absence notice confirmed sent")
            case "إغلاق متابعة غياب": return lang.t(text, "Closed an absence follow-up")
            default: return CaseKinds.typeName(text, lang)
            }
        }
    }
}
