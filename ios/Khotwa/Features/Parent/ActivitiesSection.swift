import SwiftUI

/// «الرحلات والأنشطة»: the trips and activities the school sent for the chosen child, with the price, the day, the times and what to bring.
/// The parent approves, or declines and says why (the price, or the kind of activity, or another reason); until the day before he can change his
/// answer. Nothing is paid in the app. The server decides what is allowed (app/api/parent/activities).
struct ActivitiesSection: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: FamilyStore
    let child: Child
    @State private var declining: ActivityItem?

    private var rows: [ActivityItem] {
        (store.activities?.items ?? []).filter { $0.studentId == child.id && $0.schoolId == (child.schoolId ?? "") }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if store.activities == nil {
                ProgressView().frame(maxWidth: .infinity).padding(.top, 30)
            } else if rows.isEmpty {
                EmptyState(
                    icon: "bus",
                    title: lang.t("لا توجد رحلات أو أنشطة", "No trips or activities"),
                    message: lang.t("عندما ترسل المدرسة رحلة أو نشاطًا ستجده هنا لتوافق عليه أو ترفضه.", "When the school sends a trip or an activity it appears here for you to approve or decline.")
                )
            } else {
                ForEach(rows) { item in card(item) }
            }
        }
        .sheet(item: $declining) { item in DeclineSheet(store: store, item: item) }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: Binding(get: { store.actionError != nil && declining == nil }, set: { if !$0 { store.actionError = nil } })) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    private func card(_ item: ActivityItem) -> some View {
        let offer = item.offer
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text(offer.title).font(.headline)
                Spacer()
                Pill(text: answerLabel(item), tone: answerTone(item))
            }
            Label(DateText.long(offer.date, lang.language), systemImage: "calendar").font(.subheadline)
            if !offer.destination.isEmpty {
                Label(offer.destination, systemImage: "mappin.and.ellipse").font(.subheadline)
            }
            Label(times(offer), systemImage: "clock").font(.subheadline)
            Label(lang.t("السعر: ", "Price: ") + offer.price(lang), systemImage: "banknote").font(.subheadline.weight(.semibold))
            if !offer.paymentNote.isEmpty {
                Text(offer.paymentNote).font(.footnote).foregroundColor(.secondary)
            }
            if !offer.supervisor.isEmpty {
                Text(lang.t("المشرف: ", "Supervisor: ") + offer.supervisor).font(.footnote).foregroundColor(.secondary)
            }
            if !offer.details.isEmpty {
                Text(offer.details).font(.footnote)
            }
            if !offer.bring.isEmpty {
                Label(lang.t("ما يحضره الطالب: ", "To bring: ") + offer.bring, systemImage: "bag").font(.footnote).foregroundColor(.secondary)
            }
            if item.answer == "declined" {
                Text(DeclineKinds.label(item.declineKind, lang) + (item.declineNote.isEmpty ? "" : " — " + item.declineNote)).font(.footnote).foregroundColor(Tone.red.ink)
            }
            if item.isOpen {
                if !offer.replyBy.isEmpty && item.answer == "pending" {
                    Text(lang.t("المطلوب الرد قبل ", "Please answer before ") + DateText.medium(offer.replyBy, lang.language)).font(.footnote).foregroundColor(Tone.amber.ink)
                }
                HStack(spacing: 10) {
                    Button(lang.t("أوافق", "Approve")) { Task { _ = await store.answer(item, approve: true, declineKind: "", note: "") } }
                        .buttonStyle(PrimaryButtonStyle(tone: .green))
                        .disabled(store.sending || item.answer == "approved")
                    Button(lang.t("أرفض", "Decline")) { declining = item }
                        .buttonStyle(SoftButtonStyle(tone: .red))
                        .disabled(store.sending || item.answer == "declined")
                }
            } else if item.answer == "pending" {
                Text(lang.t("انتهت مهلة الرد على هذا النشاط.", "The time to answer this activity has passed.")).font(.footnote).foregroundColor(.secondary)
            }
        }
        .card()
    }

    /// «التجمع 07:00 · الانطلاق 07:30 · العودة 13:00».
    private func times(_ offer: ActivityOffer) -> String {
        var parts = [lang.t("التجمع ", "Meet ") + offer.meetingTime]
        if !offer.departureTime.isEmpty { parts.append(lang.t("الانطلاق ", "Leave ") + offer.departureTime) }
        parts.append(lang.t("العودة ", "Back ") + offer.returnTime)
        return parts.joined(separator: " · ")
    }

    private func answerLabel(_ item: ActivityItem) -> String {
        switch item.answer {
        case "approved": return lang.t("تمت الموافقة", "Approved")
        case "declined": return lang.t("مرفوض", "Declined")
        default: return lang.t("بانتظار ردك", "Waiting for your answer")
        }
    }

    private func answerTone(_ item: ActivityItem) -> Tone {
        switch item.answer {
        case "approved": return .green
        case "declined": return .red
        default: return .amber
        }
    }
}

/// Declining asks why: the price, the kind of activity, or another reason written in words.
struct DeclineSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: FamilyStore
    let item: ActivityItem

    @State private var kind = "price"
    @State private var note = ""

    private let maxNote = 300
    private let minOtherNote = 3

    var body: some View {
        NavigationStack {
            Form {
                Section(header: Text(item.offer.title), footer: Text(lang.t("سبب الرفض يصل إلى المدرسة لتعرف ما يناسبكم.", "The reason reaches the school so it knows what suits you."))) {
                    Picker(lang.t("السبب", "Reason"), selection: $kind) {
                        ForEach(DeclineKinds.all, id: \.self) { value in Text(DeclineKinds.label(value, lang)).tag(value) }
                    }
                }
                Section(header: Text(lang.t("ملاحظة", "Note")), footer: Text("\(note.trimmed.count) / \(maxNote)")) {
                    TextEditor(text: $note).frame(minHeight: 90)
                }
                if let text = store.actionError {
                    Section { Text(text).foregroundColor(Tone.red.ink) }
                }
            }
            .navigationTitle(lang.t("رفض النشاط", "Decline the activity"))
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
            .onAppear { store.actionError = nil }
        }
    }

    private var canSend: Bool {
        let length = note.trimmed.count
        if length > maxNote || store.sending { return false }
        return kind != "other" || length >= minOtherNote
    }

    private func send() {
        Task {
            let sent = await store.answer(item, approve: false, declineKind: kind, note: note.trimmed)
            if sent { dismiss() }
        }
    }
}
