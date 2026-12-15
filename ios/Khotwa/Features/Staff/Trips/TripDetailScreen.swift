import SwiftUI
import UIKit

/// One trip or activity: its details, each student's answer, the parent's WhatsApp message, and the printable consent forms.
struct TripDetailScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: TripStore
    let tripID: String
    let school: String
    let principal: String

    @State private var filter = "all"
    @State private var query = ""
    @State private var replying: StaffTripStudent?
    @State private var notice: String?
    @State private var pdf: URL?
    @State private var preparing = false

    var body: some View {
        Group {
            if let trip = store.trip(tripID) {
                list(trip)
            } else {
                EmptyState(icon: "bus", title: lang.t("اختر الرحلة أو النشاط", "Choose a trip or activity"))
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, prompt: lang.t("البحث باسم الطالب…", "Search by student name…"))
        .sheet(item: $replying) { row in
            TripReplySheet(store: store, row: row)
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && replying == nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func list(_ trip: StaffTrip) -> some View {
        let all: [StaffTripStudent] = store.participants(of: trip.id)
        let counts: TripLogic.Counts = TripLogic.counts(all)
        let shown: [StaffTripStudent] = visible(all)
        return List {
            headerSection(trip)
            countsSection(counts)
            offerSection(trip)
            formsSection(trip, all)
            Section {
                ChipBar(items: chips(counts), selection: $filter)
                if let text = notice {
                    Label(text, systemImage: "checkmark.circle.fill").font(.footnote).foregroundColor(Tone.green.ink)
                }
                if shown.isEmpty {
                    EmptyState(icon: "person.2", title: lang.t("لا يوجد طلاب يطابقون الاختيار.", "No students match this selection."))
                }
                ForEach(shown) { row in
                    participantRow(trip, row)
                }
            } header: {
                Text(lang.t("الطلاب", "Students"))
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.load() }
    }

    // MARK: Header

    private func headerSection(_ trip: StaffTrip) -> some View {
        let arabic: Bool = lang.language.isArabic
        let meeting: String = TripLogic.formatTime(trip.meetingTime, arabic: arabic, latinDigits: true)
        let departure: String = TripLogic.formatTime(trip.departureTime ?? "", arabic: arabic, latinDigits: true)
        let back: String = TripLogic.formatTime(trip.returnTime, arabic: arabic, latinDigits: true)
        return Section {
            HStack(alignment: .top) {
                Text(trip.title).font(.headline)
                Spacer()
                Pill(text: TripLogic.kindName(trip.kind ?? "trip", lang), tone: .teal)
                if (trip.status ?? "open") == "closed" { Pill(text: lang.t("مغلقة", "Closed"), tone: .slate) }
            }
            fact(lang.t("التاريخ", "Date"), DateText.long(trip.eventDate, lang.language))
            fact(lang.t("موعد التجمع", "Meeting time"), meeting)
            if !departure.isEmpty { fact(lang.t("موعد الانطلاق", "Departure time"), departure) }
            fact(lang.t("موعد العودة", "Return time"), back)
            fact(lang.t("المشرف المسؤول", "Supervising staff member"), trip.supervisor)
            if let place = trip.destination, !place.isEmpty { fact(lang.t("الوجهة", "Destination"), place) }
            if let details = trip.details, !details.isEmpty { Text(details).font(.footnote).foregroundColor(.secondary) }
        }
    }

    private func fact(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.footnote).foregroundColor(.secondary)
            Spacer()
            Text(value).font(.subheadline)
        }
    }

    private func countsSection(_ counts: TripLogic.Counts) -> some View {
        Section {
            HStack(spacing: 10) {
                StatTile(value: String(counts.approved), label: TripLogic.responseName("approved", lang), tone: .green)
                StatTile(value: String(counts.declined), label: TripLogic.responseName("declined", lang), tone: .red)
                StatTile(value: String(counts.pending), label: TripLogic.responseName("pending", lang), tone: .amber)
            }
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
        }
    }

    // MARK: Parents' approval through the app

    private func offerSection(_ trip: StaffTrip) -> some View {
        Section {
            NavigationLink {
                ActivityOfferScreen(store: store, tripID: trip.id)
            } label: {
                Label(lang.t("طلب موافقة أولياء الأمور عبر التطبيق", "Ask the parents to approve in the app"), systemImage: "paperplane.fill")
            }
        } footer: {
            Text(lang.t("أرسل الرحلة أو النشاط بالسعر وطريقة الدفع وما يُحضر، وتابع من وافق ومن اعتذر ولماذا.", "Send the trip or activity with the price, how to pay and what to bring, and see who agreed, who declined and why."))
        }
    }

    // MARK: Consent forms

    private func formsSection(_ trip: StaffTrip, _ rows: [StaffTripStudent]) -> some View {
        Section {
            if let url = pdf {
                ShareLink(item: url) {
                    Label(lang.t("طباعة / حفظ PDF", "Print / Save PDF") + " — " + String(rows.count), systemImage: "printer.fill")
                }
            }
            if preparing {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(pdf == nil ? lang.t("معاينة وطباعة الموافقات", "Preview and print consents") : lang.t("تحديث", "Refresh")) { prepare(trip, rows) }
                    .buttonStyle(SoftButtonStyle(tone: .teal))
                    .disabled(rows.isEmpty)
            }
        } footer: {
            Text(lang.t("نموذج لكل طالب في صفحة A4، يُطبع من قائمة المشاركة.", "One form per student on an A4 page, printed from the share sheet."))
        }
    }

    private func prepare(_ trip: StaffTrip, _ rows: [StaffTripStudent]) {
        preparing = true
        Task {
            await Task.yield()
            pdf = TripConsentPDF.make(trip: trip, rows: rows, school: school, principal: principal, lang)
            preparing = false
        }
    }

    // MARK: Students

    private func chips(_ counts: TripLogic.Counts) -> [ChipItem<String>] {
        [
            ChipItem(id: "all", label: lang.t("الكل", "All") + " (" + String(counts.total) + ")", badge: 0),
            ChipItem(id: "approved", label: TripLogic.responseName("approved", lang) + " (" + String(counts.approved) + ")", badge: 0),
            ChipItem(id: "declined", label: TripLogic.responseName("declined", lang) + " (" + String(counts.declined) + ")", badge: 0),
            ChipItem(id: "pending", label: TripLogic.responseName("pending", lang) + " (" + String(counts.pending) + ")", badge: 0),
        ]
    }

    private func visible(_ rows: [StaffTripStudent]) -> [StaffTripStudent] {
        let words: String = query.trimmed
        return rows.filter { row in
            if filter != "all" && (row.response ?? "pending") != filter { return false }
            return words.isEmpty || row.name.contains(words)
        }
    }

    private func participantRow(_ trip: StaffTrip, _ row: StaffTripStudent) -> some View {
        let response: String = row.response ?? "pending"
        let place: String = row.grade + " / " + row.classroom
        return HStack(alignment: .top, spacing: 8) {
            VStack(alignment: .leading, spacing: 3) {
                Text(row.name).font(.subheadline.weight(.semibold))
                Text(place).font(.footnote).foregroundColor(.secondary)
                HStack(spacing: 6) {
                    Pill(text: TripLogic.responseName(response, lang), tone: tone(response))
                    let source: String = TripLogic.sourceName(row.source ?? "", lang)
                    if !source.isEmpty { Pill(text: source, tone: .slate) }
                }
                if let notes = row.notes, !notes.isEmpty { Text(notes).font(.caption).foregroundColor(.secondary) }
            }
            Spacer()
            actions(trip, row)
        }
        .padding(.vertical, 2)
    }

    private func tone(_ response: String) -> Tone {
        switch response {
        case "approved": return .green
        case "declined": return .red
        default: return .amber
        }
    }

    private func actions(_ trip: StaffTrip, _ row: StaffTripStudent) -> some View {
        Menu {
            Button { sendMessage(trip, row) } label: { Label(lang.t("فتح واتساب بالرسالة", "Open WhatsApp with message"), systemImage: "message.fill") }
            Button { copyMessage(trip, row) } label: { Label(lang.t("نسخ الرسالة", "Copy message"), systemImage: "doc.on.doc") }
            if TripLogic.acceptsAnswers(trip) {
                Button { store.actionError = nil; replying = row } label: { Label(lang.t("تسجيل الرد المستلم", "Record received response"), systemImage: "square.and.pencil") }
            }
        } label: {
            Image(systemName: "ellipsis.circle").font(.title3).foregroundColor(Brand.solid)
        }
    }

    private func message(_ trip: StaffTrip, _ row: StaffTripStudent) -> String {
        TripLogic.message(trip: trip, studentName: row.name, school: school)
    }

    private func sendMessage(_ trip: StaffTrip, _ row: StaffTripStudent) {
        guard let url = RepeatedAbsence.whatsappURL(phone: row.phone ?? "", message: message(trip, row)) else {
            store.actionError = lang.t("رقم ولي الأمر غير صالح لواتساب. راجعه في ملف الطالب.", "The parent's number is not valid for WhatsApp. Check it in the student's file.")
            return
        }
        openURL(url)
    }

    private func copyMessage(_ trip: StaffTrip, _ row: StaffTripStudent) {
        UIPasteboard.general.string = message(trip, row)
        notice = lang.t("تم نسخ الرسالة", "Message copied")
    }
}

/// «تسجيل الرد المستلم»: what the parent answered and how the answer came.
struct TripReplySheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: TripStore
    let row: StaffTripStudent

    @State private var reply: TripReplyDraft
    @State private var problem: String?

    init(store: TripStore, row: StaffTripStudent) {
        self.store = store
        self.row = row
        _reply = State(initialValue: TripReplyDraft(row))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section(header: Text(row.name)) {
                    Picker(lang.t("الاستجابة", "Response"), selection: $reply.response) {
                        ForEach(TripLogic.responses, id: \.self) { Text(TripLogic.responseName($0, lang)).tag($0) }
                    }
                    Picker(lang.t("مصدر الرد", "Response source"), selection: $reply.source) {
                        Text(lang.t("اختر", "Choose")).tag("")
                        ForEach(TripLogic.sources, id: \.self) { Text(TripLogic.sourceName($0, lang)).tag($0) }
                    }
                    .disabled(reply.response == "pending")
                }
                Section(header: Text(lang.t("ملاحظات", "Notes")), footer: Text("\(reply.notes.count) / 3000")) {
                    TextEditor(text: Binding(get: { reply.notes }, set: { reply.notes = String($0.prefix(3000)) })).frame(minHeight: 80)
                }
                footerSection
            }
            .navigationTitle(lang.t("تسجيل الرد المستلم", "Record received response"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { store.actionError = nil; dismiss() }
                }
            }
            .alert(lang.t("تعذر حفظ الرد", "Could not save the response"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
            .onChange(of: reply) { _ in problem = nil }
        }
    }

    private var footerSection: some View {
        Section {
            if let text = problem {
                Label(text, systemImage: "exclamationmark.circle.fill").foregroundColor(Tone.red.ink).font(.footnote)
            }
            if store.saving {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(lang.t("حفظ الرد", "Save response")) { submit() }
                    .buttonStyle(PrimaryButtonStyle())
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
    }

    private func submit() {
        problem = reply.problem(lang)
        guard problem == nil else { return }
        let ready: TripReplyDraft = reply
        Task {
            if await store.record(row, ready) { dismiss() }
        }
    }
}
