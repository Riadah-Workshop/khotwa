import SwiftUI

/// «مراجعة التسجيل الجماعي»: what will be written, for whom, before anything is sent.
struct BatchReviewSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var staff: StaffStore
    let draft: BatchCaseDraft
    /// The names of the chosen students, in the order they were chosen.
    let names: [String]
    /// Called when the group was saved.
    let onSaved: (BatchOutcome) -> Void

    var body: some View {
        NavigationStack {
            List {
                summarySection
                namesSection
                noteSection
                actionSection
            }
            .listStyle(.insetGrouped)
            .navigationTitle(lang.t("مراجعة التسجيل الجماعي", "Review group entry"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(lang.t("إلغاء", "Cancel")) { staff.actionError = nil; dismiss() }
                        .disabled(staff.saving)
                }
            }
            .alert(lang.t("تعذر تسجيل المجموعة", "Could not save the group entry"), isPresented: Binding(get: { staff.actionError != nil }, set: { if !$0 { staff.actionError = nil } })) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(staff.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(staff.saving)
    }

    private var summaryText: String {
        let when: String = draft.day + " " + DateText.clock(draft.shared.occurredAt)
        return String(names.count) + " " + lang.t("طالب", "students") + " • " + when
    }

    private var kindText: String {
        lang.t("نوع الحالة", "Kind of case") + ": " + CaseKinds.typeName(draft.type, lang)
    }

    private var answersText: String {
        CaseKinds.summary(draft.type, CaseKinds.cleaned(draft.type, draft.shared.extra))
    }

    private var summarySection: some View {
        Section {
            Text(summaryText).font(.subheadline.weight(.semibold))
            Text(kindText).font(.subheadline)
            if !answersText.isEmpty { Text(answersText).font(.subheadline).foregroundColor(.secondary) }
            if !CaseKinds.detailsFromFields(draft.type) && !draft.shared.details.trimmed.isEmpty {
                Text(draft.shared.details.trimmed).font(.subheadline)
            }
            Text(lang.t("الإجراء", "Action") + ": " + draft.shared.actionText).font(.subheadline)
            Text(followText).font(.footnote).foregroundColor(.secondary)
        }
    }

    private var followText: String {
        draft.shared.followStatus == "open" ? lang.t("تحتاج إلى متابعة", "Needs follow-up") : lang.t("لا تحتاج إلى متابعة", "No follow-up needed")
    }

    private var namesSection: some View {
        Section {
            ForEach(Array(names.enumerated()), id: \.offset) { _, name in
                Text(name).font(.subheadline)
            }
        } header: {
            Text(lang.t("الطلاب", "Students"))
        }
    }

    private var noteSection: some View {
        Section {
            Text(lang.t("سيُحفظ لكل طالب سجل مستقل بالبيانات المشتركة أعلاه. تحقق من تطابق السبب وبيانات المستلم أو الزائر مع جميع الطلاب المحددين قبل التأكيد.", "A separate record will be saved for each student using the shared details above. Check that the reason and recipient or visitor details apply to every selected student before confirming."))
                .font(.footnote)
                .foregroundColor(.secondary)
        }
    }

    private var actionSection: some View {
        Section {
            if staff.saving {
                HStack { Spacer(); ProgressView(); Spacer() }
            } else {
                Button(lang.t("تأكيد تسجيل المجموعة", "Confirm group entry")) { confirm() }
                    .buttonStyle(PrimaryButtonStyle())
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
                Button(lang.t("إلغاء", "Cancel")) { staff.actionError = nil; dismiss() }
                    .buttonStyle(SoftButtonStyle(tone: .slate))
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.clear)
            }
        }
    }

    private func confirm() {
        let ready: BatchCaseDraft = draft
        Task {
            if let outcome = await staff.saveBatch(ready) {
                onSaved(outcome)
                dismiss()
            }
        }
    }
}
