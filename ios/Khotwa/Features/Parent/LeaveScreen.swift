import SwiftUI

/// The new request form: which child, which day, why. A request is taken only on a school day and inside the school's hours (8:00 to 12:30
/// unless the school set others): outside them the form says so and Send stays off. The server decides (app/api/parent/leave).
struct LeaveFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ParentStore
    let preselected: Child?

    @State private var childKey = ""
    @State private var date = Date()
    @State private var reason = ""

    private let minReason = 3
    private let maxReason = 500

    var body: some View {
        NavigationStack {
            Form {
                Section(lang.t("الابن", "Child")) {
                    Picker(lang.t("الابن", "Child"), selection: $childKey) {
                        ForEach(store.children, id: \.listID) { child in
                            Text(child.name).tag(child.listID)
                        }
                    }
                }
                if let notice = closedNotice {
                    Section { Text(notice).foregroundColor(Tone.amber.ink) }
                }
                Section(header: Text(lang.t("تاريخ الاستئذان", "Day of leave")), footer: Text(dateHint).foregroundColor(dayOff ? Tone.red.ink : .secondary)) {
                    DatePicker(
                        lang.t("التاريخ", "Date"),
                        selection: $date,
                        in: earliestDate...max(DateText.addingDays(store.leaves?.daysAhead ?? 30), earliestDate),
                        displayedComponents: .date
                    )
                }
                Section(
                    header: Text(lang.t("السبب", "Reason")),
                    footer: Text("\(reason.trimmed.count) / \(maxReason)")
                ) {
                    TextEditor(text: $reason).frame(minHeight: 110)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .environment(\.calendar, DateText.calendar)
            .environment(\.timeZone, DateText.riyadh)
            .navigationTitle(lang.t("طلب استئذان", "Leave request"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if store.sending {
                        ProgressView()
                    } else {
                        Button(lang.t("إرسال", "Send")) { send() }.disabled(!canSend)
                    }
                }
            }
            .onAppear {
                store.actionError = nil
                if childKey.isEmpty { childKey = preselected?.listID ?? store.children.first?.listID ?? "" }
                // The form opens on the first school day (today when it is one).
                if DateText.day(date) < earliestDay { date = earliestDate }
            }
            // The window moves with the clock (it opens at the start of the school day and closes at its end): ask again while the form is open.
            .task {
                while !Task.isCancelled {
                    try? await Task.sleep(nanoseconds: 30_000_000_000)
                    if Task.isCancelled { break }
                    await store.refreshLeaveWindow()
                }
            }
        }
    }

    /// The first school day a request may be for (today when it is one). An older server does not say: today.
    private var earliestDay: String { store.leaves?.earliest ?? DateText.today() }
    private var earliestDate: Date {
        guard let day = store.leaves?.earliest, day > DateText.today(), let date = DateText.date(fromDay: day) else { return Date() }
        return date
    }

    /// The chosen child's school's window now: its hours and whether a request can be sent. Nil while the server has not said (an older server).
    private var window: LeaveSchoolWindow? { store.leaves?.schools?[selected?.schoolId ?? ""] }
    private var closed: Bool { window?.open == false }
    private var holidays: [LeaveHoliday] { store.leaves?.holidays ?? [] }
    private var dayOff: Bool { !SchoolCalendar.isSchoolDay(DateText.day(date), holidays: holidays) }

    /// Why the form is closed right now and when it opens again, in the person's language; nil while it is open.
    private var closedNotice: String? {
        guard let window = window, !window.open else { return nil }
        let opens: String
        if let day = window.opensDay, !day.isEmpty {
            opens = window.why == "before"
                ? lang.t("اليوم الساعة \(window.start)", "today at \(window.start)")
                : lang.t("\(DateText.long(day, lang.language)) الساعة \(window.start)", "\(DateText.long(day, lang.language)) at \(window.start)")
        } else {
            opens = ""
        }
        let name = lang.language.isArabic ? (window.holiday ?? "") : ((window.holidayEn ?? "").isEmpty ? (window.holiday ?? "") : (window.holidayEn ?? ""))
        let tail = opens.isEmpty ? "" : lang.t(" تُفتح الطلبات \(opens).", " Requests open again \(opens).")
        switch window.why {
        case "before":
            return lang.t("طلبات الاستئذان تُقبل في أيام الدراسة من الساعة \(window.start) إلى \(window.end).", "Leave requests are taken on school days from \(window.start) to \(window.end).") + tail
        case "after":
            return lang.t("انتهى وقت طلب الاستئذان لليوم (من \(window.start) إلى \(window.end)).", "Leave requests are closed for today (\(window.start) to \(window.end)).") + tail
        case "holiday":
            let label = name.isEmpty ? "" : " (\(name))"
            return lang.t("اليوم إجازة\(label)، فلا تُقبل طلبات الاستئذان.", "Today is a holiday\(label), so leave requests are not taken.") + tail
        default:
            return lang.t("اليوم من عطلة نهاية الأسبوع (الجمعة والسبت)، فلا تُقبل طلبات الاستئذان.", "Today is the weekend (Friday and Saturday), so leave requests are not taken.") + tail
        }
    }

    private var dateHint: String {
        if dayOff {
            return lang.t("هذا اليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة.", "That day is a day off (Friday, Saturday or a holiday). Choose a school day.")
        }
        guard let window = window else { return "" }
        return lang.t("تُقبل الطلبات في أيام الدراسة من الساعة \(window.start) إلى \(window.end) (بتوقيت الرياض)، لليوم أو لأيام الدراسة القادمة.",
                      "Requests are taken on school days from \(window.start) to \(window.end) (Riyadh time), for today or a coming school day.")
    }

    private var selected: Child? { store.children.first(where: { $0.listID == childKey }) }

    private var canSend: Bool {
        let length = reason.trimmed.count
        return selected != nil && length >= minReason && length <= maxReason && !store.sending && !closed && !dayOff
    }

    private func send() {
        guard let child = selected else { return }
        Task {
            let sent = await store.requestLeave(child: child, day: DateText.day(date), reason: reason.trimmed)
            if sent { dismiss() }
        }
    }
}
