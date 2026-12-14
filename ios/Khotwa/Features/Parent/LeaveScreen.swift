import SwiftUI

/// The new request form: which child, which day, what time he leaves, why. The request can be sent at any hour; the leave itself must be on a
/// school day and at a time inside the school's hours (8:00 to 12:30 unless the school set others), and for today not already gone. The form says
/// so and Send stays off; the server decides (app/api/parent/leave).
struct LeaveFormView: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ParentStore
    let preselected: Child?

    @State private var childKey = ""
    @State private var date = Date()
    @State private var time = Date()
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
                Section(header: Text(lang.t("يوم الاستئذان", "Day of leave")), footer: Text(dateHint).foregroundColor(dayOff ? Tone.red.ink : .secondary)) {
                    DatePicker(
                        lang.t("التاريخ", "Date"),
                        selection: $date,
                        in: earliestDate...max(DateText.addingDays(store.leaves?.daysAhead ?? 30), earliestDate),
                        displayedComponents: .date
                    )
                }
                Section(header: Text(lang.t("وقت خروج الابن", "Time your child leaves")), footer: Text(timeHint).foregroundColor(timeProblem != nil ? Tone.red.ink : .secondary)) {
                    if let range = timeRange {
                        DatePicker(lang.t("الوقت", "Time"), selection: timeBinding, in: range, displayedComponents: .hourAndMinute)
                    } else {
                        DatePicker(lang.t("الوقت", "Time"), selection: timeBinding, displayedComponents: .hourAndMinute)
                    }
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
                // The form opens on the first day a leave can still be asked for (today when it is a school day with time left).
                if DateText.day(date) < earliestDay { date = earliestDate }
                if let hours = hours, let start = DateText.date(day: DateText.today(), clock: hours.start) { time = start }
            }
            // Another child may be at a school with other hours: start that school's day again.
            .onChange(of: childKey) { _ in
                if let hours = hours, let start = DateText.date(day: DateText.today(), clock: hours.start) { time = start }
                if DateText.day(date) < earliestDay { date = earliestDate }
            }
            // Ask the server again as the form opens: the first day moves on once the school day is nearly over.
            .task { await store.refreshLeaveWindow() }
        }
    }

    /// The first day a leave can still be asked for at the chosen child's school. An older server does not say: today.
    private var earliestDay: String { hours?.earliest ?? DateText.today() }
    private var earliestDate: Date {
        guard let day = hours?.earliest, day > DateText.today(), let date = DateText.date(fromDay: day) else { return Date() }
        return date
    }

    /// The chosen child's school's hours for a leave. Nil while the server has not said (an older server).
    private var hours: LeaveSchoolHours? { store.leaves?.schools?[selected?.schoolId ?? ""] }
    private var holidays: [LeaveHoliday] { store.leaves?.holidays ?? [] }
    private var dayOff: Bool { !SchoolCalendar.isSchoolDay(DateText.day(date), holidays: holidays) }

    /// The times the picker offers: the school's start up to the last minute before its end.
    private var timeRange: ClosedRange<Date>? {
        guard let hours = hours, let last = SchoolCalendar.lastLeaveTime(end: hours.end),
              let from = DateText.date(day: DateText.today(), clock: hours.start), let to = DateText.date(day: DateText.today(), clock: last), from <= to else { return nil }
        return from...to
    }

    /// The picker's date is only a carrier for the time: it is kept on today's date in Riyadh, whatever day the leave is for.
    private var timeBinding: Binding<Date> {
        Binding(get: { time }, set: { time = $0 })
    }
    private var leaveTime: String { DateText.clock(time) }

    /// What is wrong with the time chosen, for the line under the picker; nil when it is fine.
    private enum TimeProblem { case outOfHours, past }
    private var timeProblem: TimeProblem? {
        if let hours = hours, !SchoolCalendar.isInsideHours(leaveTime, start: hours.start, end: hours.end) { return .outOfHours }
        if SchoolCalendar.isPast(day: DateText.day(date), time: leaveTime) { return .past }
        return nil
    }

    private var dateHint: String {
        if dayOff {
            return lang.t("هذا اليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة.", "That day is a day off (Friday, Saturday or a holiday). Choose a school day.")
        }
        return lang.t("أيام الدراسة من الأحد إلى الخميس، دون الإجازات الرسمية. يمكنك إرسال الطلب في أي وقت.", "School days are Sunday to Thursday, not on official holidays. You can send the request at any time.")
    }

    private var timeHint: String {
        switch timeProblem {
        case .outOfHours:
            let range = hours.map { "\($0.start) - \($0.end)" } ?? ""
            return lang.t("الوقت يجب أن يكون أثناء الدوام المدرسي (\(range)).", "The time must be during school hours (\(range)).")
        case .past:
            return lang.t("هذا الوقت مضى اليوم. اختر وقتًا لاحقًا أو يومًا آخر.", "That time has already passed today. Choose a later time or another day.")
        case nil:
            guard let hours = hours else { return "" }
            return lang.t("الدوام المدرسي من \(hours.start) إلى \(hours.end) (بتوقيت الرياض).", "School hours are \(hours.start) to \(hours.end) (Riyadh time).")
        }
    }

    private var selected: Child? { store.children.first(where: { $0.listID == childKey }) }

    private var canSend: Bool {
        let length = reason.trimmed.count
        return selected != nil && length >= minReason && length <= maxReason && !store.sending && !dayOff && timeProblem == nil
    }

    private func send() {
        guard let child = selected else { return }
        Task {
            let sent = await store.requestLeave(child: child, day: DateText.day(date), time: leaveTime, reason: reason.trimmed)
            if sent { dismiss() }
        }
    }
}
