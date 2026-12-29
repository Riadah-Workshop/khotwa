import SwiftUI

/// One trip, as the person on the bus runs it: who is on and who is not, the stop the bus is heading to, the camera for the cards, the hand entries for the
/// days a card or the camera fails, the sticker behind the bus, and the close card that says what is still missing. With `canRun` off (the operator) the same
/// trip is shown to read, with nothing to press.
struct BusTripScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.openURL) private var openURL
    @ObservedObject var store: BusStore
    var canRun = true
    /// Student Affairs: opens what the bus kept about one child (the rows are not pressed otherwise when nothing can be run).
    var inspect: ((BusTripRider) -> Void)? = nil

    @State private var wish = "toggle"
    @State private var scanning = false
    @State private var scanningRear = false
    @State private var finding = false
    @State private var picked: BusTripRider?
    @State private var reasonTarget: BusReasonTarget?
    @State private var confirmClose = false
    @State private var rearLine = ""
    @State private var confirmBreakdown = false
    /// Children the driver said «he stays with me» for: only this screen forgets them (the school's alert stays until a person settles it).
    @State private var staying: Set<String> = []
    @State private var lastWrong = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let trip = store.trip {
                    content(trip)
                } else if let message = store.loadError {
                    LoadFailure(message: message) { Task { await store.refreshTrip() } }
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(store.trip?.routeName ?? lang.t("الرحلة", "Trip"))
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await store.refreshTrip() }
        .task(id: store.trip?.id) {
            await store.flushQueue()
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 20_000_000_000)
                if Task.isCancelled { break }
                if scenePhase == .active {
                    await store.flushQueue()
                    await store.refreshTrip()
                }
            }
        }
        .onChange(of: scenePhase) { phase in
            guard phase == .active else { return }
            Task {
                await store.flushQueue()
                await store.refreshTrip()
            }
        }
        // When the last child is counted the phone buzzes once (and the green line says so): the driver is told without looking at the screen.
        .onChange(of: store.trip?.isAllAccounted == true) { counted in
            if counted && canRun { UINotificationFeedbackGenerator().notificationOccurred(.success) }
        }
        // A child on a bus that is not his (the phone buzzes when one appears) and the breakdown question: kept in one modifier so the compiler can check this long chain.
        .modifier(BusTripWatchers(wrongCount: store.trip?.wrongList.count ?? 0, canRun: canRun, confirmBreakdown: $confirmBreakdown, lastWrong: $lastWrong) {
            Task { _ = await store.reportBreakdown() }
        })
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: { Text(store.actionError ?? "") }
        .sheet(isPresented: $scanning) {
            BusScanSheet(
                title: lang.t("امسح بطاقة الطالب", "Scan the child's card"),
                hint: lang.t("وجّه الكاميرا إلى بطاقة الطالب. تبقى الكاميرا مفتوحة للطالب التالي.", "Point the camera at the child's card. It stays open for the next child."),
                handle: { code in await store.scan(code: code, wish: wish, stopId: "") }
            )
            .environmentObject(lang)
        }
        .sheet(isPresented: $scanningRear) {
            BusScanSheet(
                title: lang.t("امسح ملصق مؤخرة الحافلة", "Scan the sticker behind the bus"),
                hint: lang.t("امشِ إلى مؤخرة الحافلة بعد التأكد من خلوها من الطلاب، وامسح الملصق.", "Walk to the back of the bus after checking it is empty, and scan the sticker."),
                single: true,
                handle: { code in
                    let text = await store.rearCheck(code: code)
                    rearLine = text
                    return text
                }
            )
            .environmentObject(lang)
        }
        .sheet(isPresented: $finding) {
            BusFindSheet(store: store) { student in
                reasonTarget = enterTarget(studentId: student.id, name: student.name, wish: "board")
            }
            .environmentObject(lang)
        }
        .sheet(item: $reasonTarget) { target in
            BusReasonSheet(store: store, target: target).environmentObject(lang)
        }
        .confirmationDialog(picked?.name ?? "", isPresented: Binding(get: { picked != nil }, set: { if !$0 { picked = nil } }), titleVisibility: .visible, presenting: picked) { rider in
            if rider.status == "on_bus" {
                Button(lang.t("سجّل نزوله يدويًا", "Record that he got off, by hand")) { reasonTarget = enterTarget(studentId: rider.studentId, name: rider.name, wish: "alight") }
            } else {
                Button(lang.t("سجّل صعوده يدويًا", "Record that he got on, by hand")) { reasonTarget = enterTarget(studentId: rider.studentId, name: rider.name, wish: "board") }
            }
            if rider.status == "pending", let place = store.tripHomes[rider.studentId], let url = BusMapLinks.directions(latitude: place.lat, longitude: place.lng) {
                Button(lang.t("الاتجاهات إلى مكان صعوده", "Directions to his pick-up place")) { openURL(url) }
            }
            if rider.status != "skipped" {
                Button(lang.t("لا يركب اليوم", "Not riding today")) { reasonTarget = skipTarget(rider) }
            }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) {}
        }
        .confirmationDialog(lang.t("إغلاق الرحلة؟", "Close the trip?"), isPresented: $confirmClose, titleVisibility: .visible) {
            Button(lang.t("إغلاق الرحلة", "Close the trip"), role: .destructive) { Task { _ = await store.close() } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        } message: {
            Text(lang.t("بعد الإغلاق لا يمكن إضافة مسح جديد. يبقى السجل كما هو.", "After closing, no new scan can be added. The record stays as it is."))
        }
    }

    // MARK: The trip

    @ViewBuilder private func content(_ trip: BusTrip) -> some View {
        header(trip)
        if !store.queue.isEmpty {
            AlertStrip(
                text: lang.t("\(store.queue.count) مسح بانتظار الإشارة. اضغط لإرسالها الآن.", "\(store.queue.count) scans are waiting for a signal. Tap to send them now."),
                icon: "wifi.slash",
                tone: .amber
            ) { Task { await store.flushQueue() } }
        }
        if store.droppedScans > 0 {
            AlertStrip(
                text: lang.t("\(store.droppedScans) مسح لم يُرسل (قديم أو مرفوض). راجع الرحلة.", "\(store.droppedScans) scans could not be sent (too old or refused). Check the trip."),
                icon: "exclamationmark.triangle.fill",
                tone: .red
            ) { store.droppedScans = 0 }
        }
        if canRun && trip.isOpen { BusTrackerNotice(tracker: store.tracker) }
        if trip.isOpen && trip.isAllAccounted {
            AlertStrip(text: allCountedText(trip), icon: "checkmark.circle.fill", tone: .green)
        }
        if trip.isOpen {
            ForEach(trip.wrongList.filter { !staying.contains($0.eventId) }) { item in wrongBusCard(item) }
            if trip.isBrokenDown {
                AlertStrip(
                    text: lang.t("أُبلغ عن تعطّل الباص الساعة ", "The bus breakdown was reported at ") + BusText.clock(trip.breakdownAt ?? "") + lang.t(". أُشعر أولياء الأمور وجارٍ إرسال بديل.", ". The parents were told and a replacement is on its way."),
                    icon: "wrench.and.screwdriver.fill",
                    tone: .red
                )
            }
            ForEach(trip.due) { due in
                AlertStrip(text: dueText(due), icon: "bell.badge.fill", tone: .red)
            }
            if canRun { actions(trip) }
            if canRun { BusTripMap(tracker: store.tracker, trip: trip, homes: store.tripHomes) }
        }
        ForEach(BusGroups.byStop(trip)) { group in stopSection(trip, group) }
        logCard(trip)
        if trip.isOpen && !trip.isBrokenDown && (canRun || store.home?.me.isOperator == true) { breakdownCard }
        if canRun && trip.isOpen { closeCard(trip) }
        if !trip.isOpen { closedCard(trip) }
    }

    /// «Every child is accounted for»: the last child was counted (on the bus, got off, or marked not riding).
    private func allCountedText(_ trip: BusTrip) -> String {
        let counted = trip.counts.onBus + trip.counts.off
        let skipped = trip.counts.skipped
        let ar = "تم حصر جميع الطلاب: \(counted) من \(trip.counts.riders)" + (skipped > 0 ? "، و\(skipped) لا يركبون اليوم" : "")
        let en = "Every child is accounted for: \(counted) of \(trip.counts.riders)" + (skipped > 0 ? ", \(skipped) not riding today" : "")
        return lang.t(ar, en)
    }

    private func dueText(_ due: BusDue) -> String {
        let stop: String = due.stopName.isEmpty ? "" : " (" + due.stopName + ")"
        return due.name + " — " + BusText.due(due.need, lang) + stop
    }

    private func header(_ trip: BusTrip) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(trip.busName).font(.headline)
                    Text(BusText.direction(trip.direction, lang) + " • " + trip.routeName).font(.footnote).foregroundColor(.secondary)
                }
                Spacer()
                Pill(text: trip.isOpen ? lang.t("مفتوحة", "Open") : lang.t("مغلقة", "Closed"), tone: trip.isOpen ? .green : .slate)
            }
            HStack(spacing: 8) {
                StatTile(value: String(trip.counts.onBus), label: lang.t("في الحافلة", "On the bus"), tone: .green, icon: "bus.fill")
                StatTile(value: String(trip.counts.pending), label: lang.t("لم يصعدوا", "Not on yet"), tone: .slate, icon: "hourglass")
                StatTile(value: String(trip.counts.off), label: lang.t("نزلوا", "Got off"), tone: .blue, icon: "figure.walk")
                StatTile(value: String(trip.counts.skipped), label: lang.t("لا يركبون", "Not riding"), tone: .amber, icon: "minus.circle")
            }
        }
        .card()
    }

    private func actions(_ trip: BusTrip) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if trip.readsWithReaders {
                // The bus reads its children with readers fixed in it: this phone keeps its camera for the sticker behind the bus, and the hand entry is there if a reader breaks.
                Text(lang.t("هذه الحافلة تقرأ الطلاب بأجهزة قراءة ثابتة، فلا يُسجَّل المسح بجوالك. إن تعطل الجهاز فأضف الطالب يدويًا من قائمته.", "This bus reads the children with fixed readers, so a scan on your phone is not recorded. If a reader breaks, add the child by hand from his row."))
                    .font(.footnote)
                    .foregroundColor(.secondary)
            } else {
                Picker(lang.t("نوع المسح", "What a scan means"), selection: $wish) {
                    Text(lang.t("تلقائي", "Automatic")).tag("toggle")
                    Text(lang.t("صعود", "Boarding")).tag("board")
                    Text(lang.t("نزول", "Leaving")).tag("alight")
                }
                .pickerStyle(.segmented)
                Button { scanning = true } label: { Label(lang.t("مسح بطاقات الطلاب", "Scan the children's cards"), systemImage: "qrcode.viewfinder") }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(store.working)
            }
            HStack(spacing: 10) {
                Button { finding = true } label: { Label(lang.t("إضافة طالب بالاسم", "Add by name"), systemImage: "person.badge.plus") }
                    .buttonStyle(SoftButtonStyle(tone: .teal))
                Button { scanningRear = true } label: { Label(lang.t("ملصق المؤخرة", "Rear sticker"), systemImage: "qrcode") }
                    .buttonStyle(SoftButtonStyle(tone: .violet))
            }
            if !trip.rearCheckAt.isEmpty {
                Label(lang.t("مُسح ملصق المؤخرة ", "Rear sticker scanned ") + BusText.clock(trip.rearCheckAt), systemImage: "checkmark.seal.fill")
                    .font(.footnote)
                    .foregroundColor(Tone.green.ink)
            } else if !rearLine.isEmpty {
                Text(rearLine).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }

    @ViewBuilder private func stopSection(_ trip: BusTrip, _ group: BusStopGroup) -> some View {
        let next = BusGroups.nextStop(trip)
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title(of: group)).font(.headline)
                Spacer()
                if !group.arrivedAt.isEmpty {
                    Pill(text: lang.t("وصلنا ", "Reached ") + BusText.clock(group.arrivedAt), tone: .green, icon: "checkmark")
                } else if let stop = trip.stops.first(where: { $0.id == group.id }), trip.isOpen, canRun {
                    Button(lang.t("وصلنا", "We arrived")) { Task { await store.arrive(at: stop) } }
                        .buttonStyle(SoftButtonStyle(tone: next?.id == stop.id ? .green : .slate))
                        .disabled(store.working)
                }
            }
            if group.riders.isEmpty {
                Text(lang.t("لا طلاب هنا", "No children here")).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(group.riders) { rider in
                if trip.isOpen && canRun {
                    Button { picked = rider } label: { BusRiderRow(rider: rider, tappable: true, hasPlace: rider.status == "pending" && store.tripHomes[rider.studentId] != nil) }.buttonStyle(.plain)
                } else if let inspect = inspect {
                    Button { inspect(rider) } label: { BusRiderRow(rider: rider, tappable: true, hasPlace: rider.status == "pending" && store.tripHomes[rider.studentId] != nil) }.buttonStyle(.plain)
                } else {
                    BusRiderRow(rider: rider, hasPlace: rider.status == "pending" && store.tripHomes[rider.studentId] != nil)
                }
                if rider.id != group.riders.last?.id { Divider() }
            }
        }
        .card()
    }

    private func title(of group: BusStopGroup) -> String {
        if group.id == "#extras" { return lang.t("طلاب ليسوا على القائمة", "Children not on the list") }
        if group.id.isEmpty { return lang.t("محطة لم تعد في المسار", "A stop no longer on the route") }
        return group.name
    }

    private func logCard(_ trip: BusTrip) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeader(title: lang.t("سجل الرحلة", "Trip log"), detail: String(trip.log.count))
            if trip.log.isEmpty {
                Text(lang.t("لا تسجيلات بعد", "Nothing recorded yet")).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(Array(trip.log.prefix(40))) { row in
                BusLogLine(row: row, canTakeBack: canRun && trip.isOpen) { reasonTarget = takeBackTarget(row) }
                if row.id != trip.log.prefix(40).last?.id { Divider() }
            }
        }
        .card()
    }

    /// «This child is not on your route»: his name, where he belongs, and the two answers (taken off, or he stays with the driver).
    private func wrongBusCard(_ item: BusWrongBus) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Label(lang.t("هذا الطالب ليس من مسارك", "This child is not on your route"), systemImage: "nosign")
                .font(.headline)
                .foregroundColor(Tone.red.ink)
            Text(item.studentName).font(.subheadline.weight(.semibold))
            Text(BusText.wrongBusRoutes(item, lang) + " " + lang.t("أنزله قبل أن تتحرك الحافلة.", "Take him off before the bus moves.")).font(.footnote)
            Text(lang.t("أُبلغت إدارة النقل وولي أمره.", "The transport office and his parent have been told.")).font(.footnote).foregroundColor(.secondary)
            if canRun {
                HStack(spacing: 10) {
                    Button { Task { _ = await store.takeOffWrongBus(eventId: item.eventId) } } label: { Label(lang.t("أنزلته", "I took him off"), systemImage: "figure.walk") }
                        .buttonStyle(PrimaryButtonStyle(tone: .red))
                        .disabled(store.working)
                    Button { staying.insert(item.eventId) } label: { Text(lang.t("سيبقى معي", "He stays with me")) }
                        .buttonStyle(SoftButtonStyle(tone: .slate))
                }
            }
        }
        .card()
    }

    private var breakdownCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("تعطّل الباص", "The bus broke down"))
            Text(lang.t("إن تعطّلت الحافلة اضغط هنا: يصل أولياء أمور الطلاب الذين لم ينزلوا إشعار بأن بديلًا في الطريق.", "If the bus breaks down press here: the parents of the children who have not got off are told a replacement is on its way.")).font(.footnote).foregroundColor(.secondary)
            Button { confirmBreakdown = true } label: { Label(lang.t("تعطّل الباص", "The bus broke down"), systemImage: "wrench.and.screwdriver.fill") }
                .buttonStyle(PrimaryButtonStyle(tone: .red))
                .disabled(store.working)
        }
        .card()
    }

    private func closeCard(_ trip: BusTrip) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: lang.t("إغلاق الرحلة", "Close the trip"))
            if trip.problems.isEmpty {
                Label(lang.t("كل الشروط مستوفاة. يمكنك إغلاق الرحلة.", "Everything is in order. You can close the trip."), systemImage: "checkmark.seal.fill")
                    .font(.subheadline)
                    .foregroundColor(Tone.green.ink)
            } else {
                ForEach(trip.problems) { problem in
                    VStack(alignment: .leading, spacing: 3) {
                        Label(BusText.closeProblem(problem.code, lang), systemImage: "exclamationmark.triangle.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(Tone.amber.ink)
                        if !problem.students.isEmpty {
                            Text(problem.students.map { $0.name }.joined(separator: lang.t("، ", ", "))).font(.footnote).foregroundColor(.secondary)
                        }
                    }
                }
            }
            if let message = store.stepError {
                Text(message).font(.footnote).foregroundColor(Tone.red.ink)
            }
            Button(lang.t("إغلاق الرحلة", "Close the trip")) { confirmClose = true }
                .buttonStyle(PrimaryButtonStyle(tone: .red))
                .disabled(store.working || !trip.problems.isEmpty)
        }
        .card()
    }

    private func closedCard(_ trip: BusTrip) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Label(lang.t("أُغلقت الرحلة ", "The trip was closed ") + BusText.clock(trip.closedAt), systemImage: "lock.fill").font(.subheadline.weight(.semibold))
            if !trip.closedByName.isEmpty {
                Text(trip.closedByName).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }

    // MARK: Forms

    private func enterTarget(studentId: String, name: String, wish: String) -> BusReasonTarget {
        BusReasonTarget(
            title: name,
            detail: wish == "alight" ? lang.t("لماذا يُسجَّل نزوله يدويًا؟", "Why is his leaving recorded by hand?") : lang.t("لماذا يُسجَّل صعوده يدويًا؟", "Why is his boarding recorded by hand?"),
            codes: BusReasons.manual,
            confirm: lang.t("تسجيل", "Record"),
            submit: { code, note in await store.enter(studentId: studentId, wish: wish, reason: code, note: note, stopId: "") }
        )
    }

    private func skipTarget(_ rider: BusTripRider) -> BusReasonTarget {
        BusReasonTarget(
            title: rider.name,
            detail: lang.t("لماذا لا يركب اليوم؟", "Why is he not riding today?"),
            codes: BusReasons.skip,
            confirm: lang.t("تأكيد", "Confirm"),
            submit: { code, note in await store.skip(studentId: rider.studentId, reason: code, note: note) }
        )
    }

    private func takeBackTarget(_ row: BusLogRow) -> BusReasonTarget {
        BusReasonTarget(
            title: BusText.line(kind: row.kind, name: row.studentName, stop: row.stopName, lang),
            detail: lang.t("لماذا يُلغى هذا التسجيل؟ يبقى في السجل مع الإلغاء.", "Why is this row taken back? It stays in the log, marked."),
            codes: BusReasons.void,
            confirm: lang.t("تراجع", "Take back"),
            submit: { code, note in await store.takeBack(eventId: row.id, reason: code, note: note) }
        )
    }
}

/// The buzz for a child on the wrong bus and the «did the bus break down?» question, as one modifier (the screen's own chain of modifiers is long).
private struct BusTripWatchers: ViewModifier {
    @EnvironmentObject private var lang: LanguageStore
    let wrongCount: Int
    let canRun: Bool
    @Binding var confirmBreakdown: Bool
    @Binding var lastWrong: Int
    let report: () -> Void

    init(wrongCount: Int, canRun: Bool, confirmBreakdown: Binding<Bool>, lastWrong: Binding<Int>, report: @escaping () -> Void) {
        self.wrongCount = wrongCount
        self.canRun = canRun
        self._confirmBreakdown = confirmBreakdown
        self._lastWrong = lastWrong
        self.report = report
    }

    func body(content: Content) -> some View {
        content
            .onChange(of: wrongCount) { count in
                if count > lastWrong && canRun { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
                lastWrong = count
            }
            .confirmationDialog(lang.t("الإبلاغ عن تعطّل الباص؟", "Report that the bus broke down?"), isPresented: $confirmBreakdown, titleVisibility: .visible) {
                Button(lang.t("نعم، تعطّل الباص", "Yes, it broke down"), role: .destructive) { report() }
                Button(lang.t("لا", "No"), role: .cancel) {}
            } message: {
                Text(lang.t("سيصل أولياء أمور الطلاب الذين لم ينزلوا إشعار بأن الحافلة تعطّلت وأن بديلًا في الطريق، وتُبلَّغ إدارة النقل.", "The parents of the children who have not got off are told the bus broke down and a replacement is on its way, and the transport office is alerted."))
            }
    }
}
