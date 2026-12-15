import SwiftUI

/// Activity approvals: send a trip or activity from the school's list to the parents of its children through the app, remind those who have not
/// answered, take it back, and see who agreed, who declined and why. The place, times and supervisor come from the trip; the school adds the price,
/// how to pay, what to bring and the day it wants the answers by.
struct ActivityOfferScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: TripStore
    let tripID: String

    @State private var price = ""
    @State private var paymentNote = ""
    @State private var bring = ""
    @State private var wantsReplyDay = false
    @State private var replyDay = Date()
    @State private var filter = "all"
    @State private var confirming: String?
    @State private var notice: String?

    private var trip: StaffTrip? { store.trip(tripID) }
    private var today: String { store.offer?.today ?? DateText.today() }
    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    var body: some View {
        Group {
            if let trip = trip, let state = store.offer, store.offerTrip == tripID {
                List {
                    if let text = notice { Section { Label(text, systemImage: "checkmark.circle.fill").font(.footnote).foregroundColor(Tone.green.ink) } }
                    if let offer = state.offer { sent(trip, offer, state) } else { form(trip) }
                }
                .listStyle(.insetGrouped)
                .refreshable { await store.loadOffer(tripID) }
            } else if let message = store.loadError {
                ScrollView { LoadFailure(message: message) { Task { await store.loadOffer(tripID) } }.padding(18) }
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(lang.t("موافقة أولياء الأمور", "Parents' approval"))
        .navigationBarTitleDisplayMode(.inline)
        .task { await store.loadOffer(tripID) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
        .alert(confirmTitle, isPresented: Binding(get: { confirming != nil }, set: { if !$0 { confirming = nil } })) {
            Button(confirmButton, role: confirming == "cancel" ? .destructive : nil) { if let op = confirming { run(op) } }
            Button(lang.t("إلغاء", "Cancel"), role: .cancel) { confirming = nil }
        } message: {
            Text(confirmMessage)
        }
    }

    private var participants: Int { store.participants(of: tripID).count }

    private var confirmTitle: String {
        switch confirming {
        case "send": return lang.t("إرسال الطلب لأولياء الأمور؟", "Send this to the parents?")
        case "remind": return lang.t("إرسال تذكير؟", "Send a reminder?")
        default: return lang.t("سحب الطلب؟", "Take the request back?")
        }
    }

    private var confirmButton: String {
        switch confirming {
        case "send": return lang.t("إرسال", "Send")
        case "remind": return lang.t("تذكير", "Remind")
        default: return lang.t("سحب الطلب", "Take it back")
        }
    }

    private var confirmMessage: String {
        switch confirming {
        case "send": return lang.t("يصل إشعار إلى أولياء أمور طلاب هذه الرحلة، ولا يمكن تعديل الطلب بعد إرساله؛ يمكن سحبه وإرساله من جديد.", "The parents of this trip's students get a notification. The request cannot be edited after it is sent; it can be taken back and sent again.")
        case "remind": return lang.t("يصل التذكير لمن لم يردّ فقط، وتذكير واحد في اليوم.", "Only those who have not answered get it, one reminder a day.")
        default: return lang.t("يُبلَّغ أولياء الأمور، وتعود ردودهم من التطبيق إلى «بانتظار الرد» (الردود الورقية تبقى).", "The parents are told, and their answers from the app go back to «waiting» (paper answers stay).")
        }
    }

    private func run(_ op: String) {
        confirming = nil
        Task {
            if op == "send", let trip = trip {
                let draft = ActivityOfferSend(tripId: trip.id, price: price.trimmed, paymentNote: paymentNote.trimmed, bring: bring.trimmed, replyBy: wantsReplyDay ? DateText.day(replyDay) : "")
                if let done = await store.sendOffer(draft) {
                    var text = lang.t("أُرسل الطلب إلى ", "Sent to ") + String(done.sent ?? 0) + lang.t(" من أولياء الأمور.", " parents.")
                    if let none = done.noPhone, none > 0 { text += " " + lang.t("\(none) بلا رقم صالح؛ يبقى لهم النموذج الورقي.", "\(none) have no usable number; the paper form stays for them.") }
                    if done.notified == false { text += " " + lang.t("تعذر إرسال بعض الإشعارات؛ الطلب قائم في تطبيقهم.", "Some notifications could not be sent; the request stands in their app.") }
                    notice = text
                }
            } else if let offer = store.offer?.offer {
                if let done = await store.commandOffer(op, offerId: offer.id, tripId: tripID) {
                    notice = op == "remind" ? lang.t("أُرسل التذكير إلى ", "Reminded ") + String(done.reminded ?? 0) + lang.t(" من أولياء الأمور.", " parents.") : lang.t("سُحب الطلب.", "The request was taken back.")
                }
            }
        }
    }

    // MARK: Before it is sent

    private func form(_ trip: StaffTrip) -> some View {
        Group {
            if ActivityOfferRules.canSend(trip, today: today) {
                Section {
                    TextField(lang.t("السعر بالريال (فارغ = مجاني)", "Price in riyals (empty = free)"), text: $price)
                        .keyboardType(.decimalPad).environment(\.layoutDirection, .leftToRight)
                    TextField(lang.t("طريقة الدفع", "How to pay"), text: $paymentNote)
                    TextField(lang.t("ما يحضره الطالب", "What the student brings"), text: $bring, axis: .vertical).lineLimit(1...4)
                    Toggle(lang.t("تحديد آخر يوم للرد", "Set a day to answer by"), isOn: $wantsReplyDay)
                    if wantsReplyDay {
                        DatePicker(lang.t("الرد قبل", "Answer by"), selection: $replyDay, in: (DateText.date(fromDay: today) ?? Date())...(DateText.date(fromDay: trip.eventDate) ?? Date()), displayedComponents: .date)
                            .environment(\.calendar, DateText.calendar).environment(\.timeZone, DateText.riyadh)
                    }
                } header: {
                    Text(trip.title)
                } footer: {
                    Text(lang.t("الوجهة والمواعيد والمشرف تؤخذ من الرحلة. يُرسل الطلب إلى أولياء أمور \(participants) طالبًا ممن لهم رقم صالح.", "The place, times and supervisor come from the trip. It goes to the parents of \(participants) students who have a usable number."))
                }
                Section {
                    if let text = problem { Label(text, systemImage: "exclamationmark.triangle.fill").font(.footnote).foregroundColor(Tone.amber.ink) }
                    Button(lang.t("إرسال لأولياء الأمور", "Send to the parents")) { confirming = "send" }
                        .buttonStyle(PrimaryButtonStyle(tone: .green))
                        .disabled(problem != nil || store.saving || participants == 0)
                }
            } else {
                Section {
                    EmptyState(icon: "paperplane", title: lang.t("لا يمكن إرسال هذه الرحلة الآن", "This trip cannot be sent now"), message: lang.t("الرحلة مغلقة أو نُفذت، أو جاء يوم النشاط. أعد فتحها أو أنشئ غيرها.", "The trip is closed or done, or its day has come. Reopen it or make another."))
                        .listRowBackground(Color.clear)
                }
            }
        }
    }

    private var problem: String? {
        guard let trip = trip else { return nil }
        return ActivityOfferRules.problem(price: price, paymentNote: paymentNote, bring: bring, replyBy: wantsReplyDay ? DateText.day(replyDay) : "", today: today, eventDate: trip.eventDate, arabic: lang.language.isArabic)
    }

    // MARK: After it is sent

    private func sent(_ trip: StaffTrip, _ offer: ActivityOffer, _ state: ActivityOfferState) -> some View {
        let counts = state.counts
        let rows = state.answers.filter { filter == "all" || $0.answer == filter }
        return Group {
            Section {
                fact(lang.t("السعر", "Price"), ActivityOfferRules.price(offer.priceHalalas, lang))
                if let note = offer.paymentNote, !note.isEmpty { fact(lang.t("الدفع", "Payment"), note) }
                if let things = offer.bring, !things.isEmpty { fact(lang.t("يحضر الطالب", "To bring"), things) }
                if let by = offer.replyBy, !by.isEmpty { fact(lang.t("الرد قبل", "Answer by"), DateText.medium(by, lang.language)) }
                if let at = offer.sentAt, !at.isEmpty { fact(lang.t("أُرسل", "Sent"), DateText.stamp(fromISO: at, lang.language)) }
            } header: {
                Text(offer.title)
            }
            Section {
                HStack(spacing: 10) {
                    StatTile(value: String(counts.approved), label: lang.t("وافقوا", "Agreed"), tone: .green)
                    StatTile(value: String(counts.declined), label: lang.t("اعتذروا", "Declined"), tone: .red)
                    StatTile(value: String(counts.pending), label: lang.t("بانتظار الرد", "Waiting"), tone: .amber)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                if counts.declined > 0 {
                    ForEach(ActivityOfferRules.declineKinds, id: \.self) { kind in
                        let number = kind == "price" ? counts.price : (kind == "type" ? counts.type : counts.other)
                        if number > 0 { fact(ActivityOfferRules.declineName(kind, lang), String(number)) }
                    }
                }
            }
            Section {
                Button(lang.t("تذكير من لم يردّ", "Remind those who have not answered")) { confirming = "remind" }
                    .disabled(store.saving || counts.pending == 0 || state.remindedToday == true || offer.date <= today)
                Button(lang.t("سحب الطلب", "Take the request back"), role: .destructive) { confirming = "cancel" }
                    .disabled(store.saving)
            } footer: {
                if state.remindedToday == true { Text(lang.t("أُرسل تذكير اليوم. حاول غدًا.", "A reminder was sent today. Try tomorrow.")) }
                else if counts.pending == 0 { Text(lang.t("لا يوجد من لم يردّ.", "Nobody is waiting to answer.")) }
            }
            Section(lang.t("الردود", "Answers")) {
                ChipBar(items: [ChipItem(id: "all", label: lang.t("الكل", "All") + " (\(counts.total))"), ChipItem(id: "pending", label: lang.t("بانتظار الرد", "Waiting") + " (\(counts.pending))"), ChipItem(id: "approved", label: lang.t("وافقوا", "Agreed") + " (\(counts.approved))"), ChipItem(id: "declined", label: lang.t("اعتذروا", "Declined") + " (\(counts.declined))")], selection: $filter)
                    .listRowInsets(EdgeInsets())
                ForEach(rows) { row in
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(alignment: .firstTextBaseline) {
                            Text(row.studentName).font(.subheadline.weight(.semibold))
                            Spacer()
                            Pill(text: TripLogic.responseName(row.answer, lang), tone: row.answer == "approved" ? .green : (row.answer == "declined" ? .red : .amber))
                        }
                        Text(classLabel(row.grade, row.classroom)).font(.caption).foregroundColor(.secondary)
                        if row.answer == "declined" {
                            let kind = row.declineKind ?? ""
                            Text(ActivityOfferRules.declineName(kind, lang) + ((row.declineNote ?? "").isEmpty ? "" : " — " + (row.declineNote ?? ""))).font(.footnote).foregroundColor(.secondary)
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
        }
    }

    private func fact(_ label: String, _ value: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(label).font(.footnote).foregroundColor(.secondary)
            Spacer()
            Text(value).font(.subheadline).multilineTextAlignment(.trailing)
        }
    }
}
