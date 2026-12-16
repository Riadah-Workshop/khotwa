import SwiftUI

/// «الحضور في المقصف»: who is at the cafeteria now and the arrivals and departures of the last days. Only an administrator sees it; the agent's phone reports his own arrival by itself on the website.
struct CafePresenceScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: CafeStaffStore
    @ObservedObject var admin: CafeAdminStore
    @State private var ending: PresenceVisit?

    private var cafeteriaId: String { store.cafe?.id ?? "" }

    private var visits: [PresenceVisit] {
        (admin.presence?.visits ?? []).filter { $0.cafeteriaId == cafeteriaId }.sorted { $0.arrivedAt > $1.arrivedAt }
    }

    private var inside: [PresenceVisit] { visits.filter { $0.isInside } }
    private var unconfirmed: [PresenceVisit] { visits.filter { $0.isUnconfirmed } }
    private var past: [PresenceVisit] { visits.filter { !$0.isInside && !$0.isUnconfirmed } }
    private var point: PresenceCafe? { admin.presence?.cafeterias.first(where: { $0.id == cafeteriaId }) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                content
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("الحضور في المقصف", "Presence"))
        .navigationBarTitleDisplayMode(.inline)
        .task(id: cafeteriaId) { await admin.loadPresence() }
        .refreshable { await admin.loadPresence() }
        .confirmationDialog(lang.t("إنهاء هذه الإقامة؟", "End this stay?"), isPresented: Binding(get: { ending != nil }, set: { if !$0 { ending = nil } }), titleVisibility: .visible) {
            Button(lang.t("إنهاء الإقامة", "End the stay"), role: .destructive) {
                guard let visit = ending else { return }
                ending = nil
                Task { _ = await admin.endStay(visit) }
            }
            Button(lang.t("رجوع", "Back"), role: .cancel) { ending = nil }
        } message: {
            Text(lang.t("تُغلق الإقامة بوقت الإنهاء الآن وتُسجَّل أنها أُغلقت بواسطة المدير.", "The stay is closed at this moment and recorded as closed by the administrator."))
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { admin.actionError != nil }, set: { if !$0 { admin.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: { Text(admin.actionError ?? "") }
    }

    @ViewBuilder private var content: some View {
        if let message = admin.loadError, admin.presence == nil {
            LoadFailure(message: message) { Task { await admin.loadPresence() } }
        } else if admin.presence == nil {
            ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
        } else {
            locationStrip
            if admin.presence?.canEmail == true {
                Toggle(lang.t("أرسل لي بريدًا عند كل وصول ومغادرة", "E-mail me on every arrival and departure"), isOn: Binding(get: { admin.presence?.emailAlerts == true }, set: { on in Task { await admin.setEmailAlerts(on) } }))
                    .disabled(admin.busy)
                    .card()
            }
            Picker("", selection: $admin.presenceDays) {
                Text(lang.t("يوم", "1 day")).tag(1)
                Text(lang.t("7 أيام", "7 days")).tag(7)
                Text(lang.t("14 يومًا", "14 days")).tag(14)
                Text(lang.t("31 يومًا", "31 days")).tag(31)
            }
            .pickerStyle(.segmented)
            .onChange(of: admin.presenceDays) { _ in Task { await admin.loadPresence() } }
            SectionHeader(title: lang.t("داخل المقصف الآن", "Inside now"), detail: String(inside.count))
            if inside.isEmpty { Text(lang.t("لا أحد داخل المقصف الآن.", "Nobody is inside right now.")).font(.subheadline).foregroundColor(.secondary) }
            ForEach(inside) { visit in VisitLine(visit: visit, onEnd: nil) }
            if !unconfirmed.isEmpty {
                SectionHeader(title: lang.t("لم تُؤكَّد مغادرتهم", "Departure not confirmed"), detail: String(unconfirmed.count))
                Text(lang.t("انقطعت إشارة جوالهم دون تسجيل مغادرة. لا يُحتسب لهم وقت طويل؛ أنهِ الإقامة إن تأكدت.", "Their phone lost its signal without a departure. No long shift is counted; end the stay when you are sure.")).font(.footnote).foregroundColor(.secondary)
                ForEach(unconfirmed) { visit in VisitLine(visit: visit, onEnd: { ending = visit }) }
            }
            SectionHeader(title: lang.t("السجل", "Log"), detail: String(past.count))
            if past.isEmpty { Text(lang.t("لا توجد زيارات سابقة في هذه المدة.", "No earlier visits in this period.")).font(.subheadline).foregroundColor(.secondary) }
            ForEach(past) { visit in VisitLine(visit: visit, onEnd: nil) }
        }
    }

    @ViewBuilder private var locationStrip: some View {
        if let found = point, found.latitude != nil, found.longitude != nil {
            AlertStrip(text: lang.t("موقع المقصف محدد؛ يُسجَّل حضور الموظف تلقائيًا عند وصوله.", "The cafeteria's location is set; an agent's arrival is recorded by itself."), icon: "mappin.circle.fill", tone: .green)
        } else {
            AlertStrip(text: lang.t("لم يحدد مدير نظام خطوة موقع المقصف بعد، فلا يُسجَّل الحضور التلقائي.", "The system administrator has not set the cafeteria's location yet, so arrivals are not recorded."), icon: "mappin.slash", tone: .amber)
        }
    }
}

private struct VisitLine: View {
    @EnvironmentObject private var lang: LanguageStore
    let visit: PresenceVisit
    let onEnd: (() -> Void)?

    private var times: String {
        let came: String = lang.t("وصل ", "Arrived ") + DateText.stamp(fromISO: visit.arrivedAt, lang.language)
        guard let left = visit.leftAt, !left.isEmpty else { return came }
        let went: String = lang.t(" — غادر ", " — left ") + DateText.clock(fromISO: left)
        return came + went
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(visit.name).font(.body.weight(.semibold))
                Spacer()
                if visit.isInside {
                    Pill(text: lang.t("داخل المقصف", "Inside"), tone: .green, icon: "mappin")
                } else if visit.isUnconfirmed {
                    Pill(text: lang.t("غير مؤكد", "Not confirmed"), tone: .amber, icon: "questionmark")
                } else if visit.leaveReason == "closed_by_admin" {
                    Pill(text: lang.t("أنهاها المدير", "Closed by admin"), tone: .slate)
                }
            }
            Text(times).font(.footnote).foregroundColor(.secondary)
            if !visit.isInside && !visit.isUnconfirmed {
                Text(PresenceText.duration(visit.durationMin, lang)).font(.footnote).foregroundColor(.secondary)
            }
            if let phone = visit.phone, !phone.isEmpty {
                Text(phone).font(.footnote).foregroundColor(.secondary).environment(\.layoutDirection, .leftToRight)
            }
            if let onEnd = onEnd {
                Button(action: onEnd) { Label(lang.t("إنهاء الإقامة", "End the stay"), systemImage: "xmark.circle") }
                    .buttonStyle(SoftButtonStyle(tone: .amber))
            }
        }
        .card()
    }
}
