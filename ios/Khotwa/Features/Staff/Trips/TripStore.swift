import Foundation

/// The trips and activities the school asked parents to agree to: the list, a new one, and the answers as they come in.
@MainActor
final class TripStore: RemoteStore {
    @Published var data: StaffTripData?
    /// A trip is being saved or an answer recorded: buttons wait.
    @Published var saving = false
    /// The open activity offer of the trip last looked at (see TripOffers.swift).
    @Published var offer: ActivityOfferState?
    var offerTrip = ""

    func load() async {
        loading = true
        loadError = nil
        defer { loading = false }
        if let value = await run({ try await api.get(StaffTripData.self, "/api/school-work") }) { data = value }
    }

    /// A quiet reload after a change: no spinner, and a failure keeps what is on screen.
    func reload() async {
        if let value = await run(asAction: false, { try await api.get(StaffTripData.self, "/api/school-work") }) { data = value }
        loadError = nil
    }

    func trip(_ id: String) -> StaffTrip? {
        data?.trips.first(where: { $0.id == id })
    }

    func participants(of tripID: String) -> [StaffTripStudent] {
        TripLogic.participants(data?.participants ?? [], of: tripID)
    }

    /// Saves a trip with its students and returns its id, or nil when it failed (`actionError` says why).
    func create(_ draft: TripDraft) async -> String? {
        guard !saving else { return nil }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "trip-create", data: draft.payload)
        guard let answer = await run(asAction: true, { try await api.post(StaffTripSaved.self, "/api/school-work", body: request) }) else { return nil }
        await reload()
        return answer.id ?? draft.id
    }

    /// Records one parent's answer. The server refuses a row a colleague changed meanwhile (the list is reloaded either way).
    func record(_ row: StaffTripStudent, _ reply: TripReplyDraft) async -> Bool {
        guard !saving else { return false }
        saving = true
        defer { saving = false }
        let request = OpBody(op: "trip-response", data: reply.payload(for: row))
        let answer = await run(asAction: true, { try await api.post(Done.self, "/api/school-work", body: request) })
        await reload()
        return answer != nil
    }
}
