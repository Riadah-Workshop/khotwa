import SwiftUI

/// «مكان صعود ابني»: the parent chooses on the map where the bus should pick his child up, agrees in so many words that it is kept and shown to the school's bus
/// operator and the driver of his child's bus only, and can take it away at any time (the server deletes it). Nothing is saved without the agreement.
struct BusHomeSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: ParentBusStore
    let child: Child
    let record: ParentBusChild

    @State private var latitude: Double?
    @State private var longitude: Double?
    @State private var label: String
    @State private var agreed = false
    @State private var confirmRemove = false

    /// The same words as on the website (app/parent/bus-home-card.tsx): what the parent agrees to.
    private var consentText: String {
        lang.t(
            "أوافق على حفظ موقع ركوب ابني ومشاركته مع مشغّل النقل المدرسي وسائق حافلته فقط، ويمكنني حذفه في أي وقت.",
            "I agree that my child's pick-up place is kept and shared only with the school's bus operator and the driver of his bus, and that I can remove it at any time."
        )
    }

    init(store: ParentBusStore, child: Child, record: ParentBusChild) {
        self.store = store
        self.child = child
        self.record = record
        _label = State(initialValue: record.home?.label ?? "")
        _latitude = State(initialValue: record.home?.lat)
        _longitude = State(initialValue: record.home?.lng)
    }

    private var canSave: Bool { latitude != nil && longitude != nil && agreed && !store.saving }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(lang.t("حدّد مكان صعود ", "Mark where ") + record.name + lang.t(" على الخريطة.", " is picked up on the map."))
                        .font(.subheadline)
                    BusPlacePicker(start: record.home) { lat, lng in
                        latitude = lat
                        longitude = lng
                    }
                    TextField(lang.t("وصف قصير (اختياري)", "A short description (optional)"), text: $label)
                        .textFieldStyle(.roundedBorder)
                        .onChange(of: label) { text in
                            if text.count > 40 { label = String(text.prefix(40)) }
                        }
                    Toggle(consentText, isOn: $agreed).font(.footnote)
                    if let message = store.actionError {
                        Text(message).font(.footnote).foregroundColor(Tone.red.ink)
                    }
                    if record.home != nil {
                        Button(lang.t("حذف المكان", "Remove the place"), role: .destructive) { confirmRemove = true }
                            .buttonStyle(SoftButtonStyle(tone: .red))
                            .disabled(store.saving)
                    }
                }
                .padding(18)
            }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("مكان الصعود", "Pick-up place"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("حفظ", "Save")) {
                        guard let lat = latitude, let lng = longitude else { return }
                        Task {
                            if await store.saveHome(child: child, latitude: lat, longitude: lng, label: label) { dismiss() }
                        }
                    }
                    .disabled(!canSave)
                }
            }
            .confirmationDialog(lang.t("حذف مكان الصعود؟", "Remove the pick-up place?"), isPresented: $confirmRemove, titleVisibility: .visible) {
                Button(lang.t("نعم، احذف", "Yes, remove"), role: .destructive) {
                    Task {
                        if await store.removeHome(child: child) { dismiss() }
                    }
                }
                Button(lang.t("رجوع", "Back"), role: .cancel) {}
            } message: {
                Text(lang.t("لن يراه المشغّل ولا السائق بعد الآن.", "The operator and the driver will no longer see it."))
            }
        }
        .onAppear { store.actionError = nil }
    }
}
