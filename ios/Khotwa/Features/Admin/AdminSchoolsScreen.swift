import SwiftUI

/// «المدارس»: every school with its students and accounts. A school can be added, its name, code, stage and state changed, and its accounts managed.
struct AdminSchoolsScreen: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminStore
    @State private var creating = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    if let line = store.notice {
                        Label(line, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundColor(Tone.green.ink)
                    }
                    if let message = store.loadError, store.overview == nil {
                        LoadFailure(message: message) { Task { await store.load() } }
                    } else if let overview = store.overview {
                        if overview.schools.isEmpty {
                            EmptyState(icon: "building.2", title: lang.t("لا توجد مدارس", "No schools"), message: lang.t("أضف أول مدرسة من زر الإضافة.", "Add the first school with the add button."))
                        }
                        ForEach(overview.schools) { school in
                            NavigationLink {
                                AdminSchoolDetail(store: store, schoolId: school.id)
                            } label: {
                                row(school)
                            }
                            .buttonStyle(.plain)
                        }
                        if overview.legacyStudents > 0 {
                            Text(lang.t("طلاب القسم القديم (MAIN): \(overview.legacyStudents)", "Students in the old MAIN section: \(overview.legacyStudents)")).font(.footnote).foregroundColor(.secondary)
                        }
                    } else {
                        ProgressView().frame(maxWidth: .infinity).padding(.top, 60)
                    }
                }
                .padding(18)
            }
            .refreshable { await store.load() }
            .background(Brand.page.ignoresSafeArea())
            .navigationTitle(lang.t("المدارس", "Schools"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    Button { creating = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel(lang.t("إضافة مدرسة", "Add a school"))
                }
            }
            .sheet(isPresented: $creating) { CreateSchoolSheet(store: store) }
        }
    }

    private func row(_ school: AdminSchool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(school.name).font(.subheadline.weight(.bold))
                Spacer()
                Pill(text: school.isActive ? lang.t("فعّالة", "Active") : lang.t("موقوفة", "Switched off"), tone: school.isActive ? .green : .slate)
            }
            Text(AdminLabels.stage(school.stage, lang) + " • " + school.code).font(.caption).foregroundColor(.secondary)
            Text(placeName(school)).font(.caption).foregroundColor(.secondary)
            HStack(spacing: 14) {
                Label(String(school.studentCount), systemImage: "graduationcap").font(.footnote)
                Label(String(school.deputyCount), systemImage: "person.2").font(.footnote)
            }
            .foregroundColor(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func placeName(_ school: AdminSchool) -> String {
        let region = SaudiLocations.region(school.region ?? "")
        let city = SaudiLocations.city(school.region ?? "", school.city ?? "")
        let parts = [lang.t(city?.ar ?? "", city?.en ?? ""), lang.t(region?.ar ?? "", region?.en ?? "")].filter { !$0.isEmpty }
        return parts.joined(separator: lang.t("، ", ", "))
    }
}

/// A school: its place, stage and code; the system makes the code unless one is sent.
struct CreateSchoolSheet: View {
    @EnvironmentObject private var lang: LanguageStore
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: AdminStore
    @State private var name = ""
    @State private var regionId = SaudiLocations.regions.first?.id ?? ""
    @State private var cityId = SaudiLocations.regions.first?.cities.first?.id ?? ""
    @State private var stage = "general"

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var cities: [SaudiCity] { SaudiLocations.region(regionId)?.cities ?? [] }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField(lang.t("اسم المدرسة", "School name"), text: $name)
                    Picker(lang.t("المرحلة", "Stage"), selection: $stage) {
                        ForEach(AdminLabels.stages, id: \.self) { Text(AdminLabels.stage($0, lang)).tag($0) }
                    }
                }
                Section {
                    Picker(lang.t("المنطقة", "Region"), selection: $regionId) {
                        ForEach(SaudiLocations.regions) { Text(lang.t($0.ar, $0.en)).tag($0.id) }
                    }
                    Picker(lang.t("المدينة", "City"), selection: $cityId) {
                        ForEach(cities) { Text(lang.t($0.ar, $0.en)).tag($0.id) }
                    }
                } footer: {
                    Text(lang.t("يُنشئ النظام رمز المدرسة تلقائيًا.", "The system makes the school code."))
                }
            }
            .navigationTitle(lang.t("مدرسة جديدة", "New school"))
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: regionId) { _ in
                if !cities.contains(where: { $0.id == cityId }) { cityId = cities.first?.id ?? "" }
            }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(lang.t("إلغاء", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(lang.t("إنشاء", "Create")) {
                        Task {
                            if await store.createSchool(name: name, region: regionId, city: cityId, stage: stage) { dismiss() }
                        }
                    }
                    .disabled(name.trimmed.count < 3 || store.busy != nil)
                }
            }
            .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
                Button(lang.t("حسنًا", "OK"), role: .cancel) {}
            } message: {
                Text(store.actionError ?? "")
            }
        }
        .interactiveDismissDisabled(store.busy != nil)
    }
}

/// One school: its data to change, and its accounts.
struct AdminSchoolDetail: View {
    @EnvironmentObject private var lang: LanguageStore
    @ObservedObject var store: AdminStore
    let schoolId: String

    @State private var name = ""
    @State private var code = ""
    @State private var stage = "general"
    @State private var active = true
    @State private var loaded = false
    @State private var adding = false
    @State private var asking = false

    private var school: AdminSchool? { store.school(schoolId) }

    private var errorShown: Binding<Bool> {
        Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } })
    }

    private var changed: Bool {
        guard let school = school else { return false }
        return name.trimmed != school.name || code.trimmed.uppercased() != school.code || stage != (school.stage ?? "general") || active != school.isActive
    }

    private var valid: Bool {
        name.trimmed.count >= 3 && AdminRules.validCode(code.trimmed.uppercased())
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let line = store.notice {
                    Label(line, systemImage: "checkmark.circle.fill").font(.footnote.weight(.semibold)).foregroundColor(Tone.green.ink)
                }
                if let school = school {
                    form(school)
                    accountsCard(school)
                } else {
                    EmptyState(icon: "building.2", title: lang.t("المدرسة غير موجودة", "School not found"), message: "")
                }
            }
            .padding(18)
        }
        .background(Brand.page.ignoresSafeArea())
        .navigationTitle(school?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { fill() }
        .sheet(isPresented: $adding) { AccountFormSheet(store: store, schoolId: schoolId) }
        .confirmationDialog(lang.t("إيقاف هذه المدرسة؟", "Switch this school off?"), isPresented: $asking, titleVisibility: .visible) {
            Button(lang.t("حفظ وإيقاف المدرسة", "Save and switch the school off"), role: .destructive) { Task { await save() } }
            Button(lang.t("رجوع", "Back"), role: .cancel) {}
        } message: {
            Text(lang.t("يخرج مستخدموها ولا يستطيعون الدخول حتى تُشغَّل من جديد. لا تُحذف أي بيانات.", "Its users cannot sign in until it is switched on again. No data is deleted."))
        }
        .alert(lang.t("تعذر إتمام الإجراء", "Could not do that"), isPresented: errorShown) {
            Button(lang.t("حسنًا", "OK"), role: .cancel) {}
        } message: {
            Text(store.actionError ?? "")
        }
    }

    /// The fields start from the school once; a reload after a save does not overwrite what is being typed.
    private func fill() {
        guard !loaded, let school = school else { return }
        loaded = true
        name = school.name
        code = school.code
        stage = school.stage ?? "general"
        active = school.isActive
    }

    private func save() async {
        guard let school = school else { return }
        _ = await store.editSchool(school, name: name, code: code, stage: stage, active: active)
    }

    private func form(_ school: AdminSchool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(lang.t("بيانات المدرسة", "School details")).font(.headline)
            labelled(lang.t("اسم المدرسة", "School name")) {
                TextField(lang.t("اسم المدرسة", "School name"), text: $name)
            }
            labelled(lang.t("رمز المدرسة", "School code")) {
                TextField("CODE", text: $code)
                    .textInputAutocapitalization(.characters)
                    .autocorrectionDisabled()
                    .environment(\.layoutDirection, .leftToRight)
            }
            if !code.trimmed.isEmpty && !AdminRules.validCode(code.trimmed.uppercased()) {
                Label(lang.t("الرمز حروف إنجليزية كبيرة وأرقام وشرطات، من حرفين إلى 25.", "The code is capital letters, digits and dashes, 2 to 25."), systemImage: "exclamationmark.triangle.fill")
                    .font(.footnote)
                    .foregroundColor(Tone.amber.ink)
            }
            Picker(lang.t("المرحلة", "Stage"), selection: $stage) {
                ForEach(AdminLabels.stages, id: \.self) { Text(AdminLabels.stage($0, lang)).tag($0) }
            }
            Toggle(lang.t("المدرسة فعّالة", "The school is active"), isOn: $active)
            Text(lang.t("المنطقة والمدينة تتغيران من موقع خطوة.", "The region and city are changed on the Khotwa website.")).font(.caption).foregroundColor(.secondary)
            Button(lang.t("حفظ", "Save")) {
                if school.isActive && !active { asking = true } else { Task { await save() } }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!changed || !valid || store.busy != nil)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }

    private func labelled<Content: View>(_ title: String, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundColor(.secondary)
            content()
                .padding(10)
                .background(Color(.secondarySystemBackground))
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
    }

    private func accountsCard(_ school: AdminSchool) -> some View {
        let list = store.accounts(of: school.id)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(lang.t("حسابات المدرسة", "The school's accounts")).font(.headline)
                Spacer()
                if school.isActive {
                    Button { adding = true } label: { Label(lang.t("إضافة", "Add"), systemImage: "plus") }
                        .font(.subheadline.weight(.semibold))
                }
            }
            if list.isEmpty {
                Text(lang.t("لا توجد حسابات بعد.", "No accounts yet.")).font(.footnote).foregroundColor(.secondary)
            }
            ForEach(list) { account in
                AdminAccountCard(store: store, account: account)
                if account.id != list.last?.id { Divider() }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .card()
    }
}
