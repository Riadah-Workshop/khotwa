import SwiftUI

/// «موافقات الرحلات والأنشطة»: the trips and activities the school asked parents to agree to, a new one, and each parent's answer.
struct TripsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: TripStore
    @ObservedObject var staff: StaffStore

    @State private var creating = false
    @State private var notice: String?

    private var school: String {
        let name: String = staff.schoolName
        return name.isEmpty ? AttendanceLogic.fallbackSchool : name
    }

    var body: some View {
        content
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("موافقات الرحلات والأنشطة", "Trip and activity consents"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { creating = true } label: { Image(systemName: "plus.circle.fill") }
                        .accessibilityLabel(lang.t("إضافة نشاط أو رحلة", "Add activity or trip"))
                }
            }
            .task {
                if staff.data == nil { await staff.load() }
                await store.load()
            }
            .sheet(isPresented: $creating) {
                TripFormSheet(store: store, staff: staff) { _ in
                    notice = lang.t("تم تجهيز الموافقات. الطباعة وفتح واتساب لا يسجّلان موافقة ولي الأمر.", "Consents are ready. Printing and opening WhatsApp do not record the parent's consent.")
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let message = store.loadError, store.data == nil {
            LoadFailure(message: message) { Task { await store.load() } }
        } else if let data = store.data {
            list(data)
        } else {
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func list(_ data: StaffTripData) -> some View {
        let trips: [StaffTrip] = TripLogic.newestFirst(data.trips)
        return List {
            Section {
                Text(lang.t("جهّز النموذج للطباعة أو رسالة لولي الأمر. لا يحتاج ولي الأمر إلى حساب أو تسجيل دخول. تُسجّل الاستجابة يدويًا بعد استلامها.", "Prepare a printable form or a parent message. Parents do not need an account or sign-in. Record responses manually after receiving them."))
                    .font(.subheadline)
                if let text = notice {
                    Label(text, systemImage: "checkmark.circle.fill").font(.subheadline).foregroundColor(Tone.green.ink)
                }
            }
            Section(header: Text(lang.t("الموافقات المحفوظة", "Saved consents"))) {
                if trips.isEmpty {
                    EmptyState(icon: "bus", title: lang.t("لا توجد رحلات أو أنشطة بعد.", "No trips or activities yet."))
                }
                ForEach(trips) { trip in
                    NavigationLink {
                        TripDetailScreen(store: store, tripID: trip.id, school: school, principal: staff.data?.settings?["principal"] ?? "")
                    } label: {
                        card(trip, rows: data.participants)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.load() }
    }

    private func card(_ trip: StaffTrip, rows: [StaffTripStudent]) -> some View {
        let mine: [StaffTripStudent] = rows.filter { $0.tripId == trip.id }
        let counts: TripLogic.Counts = TripLogic.counts(mine)
        let meeting: String = TripLogic.formatTime(trip.meetingTime, arabic: lang.language.isArabic, latinDigits: true)
        let back: String = TripLogic.formatTime(trip.returnTime, arabic: lang.language.isArabic, latinDigits: true)
        let when: String = DateText.medium(trip.eventDate, lang.language) + " · " + meeting + " – " + back
        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top) {
                Text(trip.title).font(.subheadline.weight(.semibold))
                Spacer()
                Pill(text: TripLogic.kindName(trip.kind ?? "trip", lang), tone: .teal)
                if (trip.status ?? "open") == "closed" { Pill(text: lang.t("مغلقة", "Closed"), tone: .slate) }
            }
            Text(when).font(.footnote)
            Text(lang.t("المشرف المسؤول", "Supervising staff member") + ": " + trip.supervisor).font(.footnote).foregroundColor(.secondary)
            countsLine(counts)
        }
        .padding(.vertical, 4)
    }

    private func countsLine(_ counts: TripLogic.Counts) -> some View {
        HStack(spacing: 6) {
            Pill(text: String(counts.approved) + " " + TripLogic.responseName("approved", lang), tone: .green)
            Pill(text: String(counts.declined) + " " + TripLogic.responseName("declined", lang), tone: .red)
            Pill(text: String(counts.pending) + " " + TripLogic.responseName("pending", lang), tone: .amber)
        }
    }
}
