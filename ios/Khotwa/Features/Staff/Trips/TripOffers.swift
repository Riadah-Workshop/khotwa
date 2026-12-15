import Foundation

/// Activity approvals on `TripStore`: the offer of one trip, sending it to parents, a reminder, and taking it back.
extension TripStore {
    func loadOffer(_ tripID: String) async {
        if offerTrip != tripID {
            offer = nil
            offerTrip = tripID
        }
        if let value = await run(asAction: false, { try await api.get(ActivityOfferState.self, "/api/activity-offers", query: [URLQueryItem(name: "trip", value: tripID)]) }) { offer = value }
    }

    /// Sends the trip to the parents of its children. Nil when it failed (`actionError` says why).
    func sendOffer(_ draft: ActivityOfferSend) async -> ActivityOfferDone? {
        guard !saving, ActivityOfferRules.halalas(draft.price) != nil else { return nil }
        saving = true
        defer { saving = false }
        let answer = await run(asAction: true, { try await api.post(ActivityOfferDone.self, "/api/activity-offers", body: draft) })
        await loadOffer(draft.tripId)
        return answer
    }

    /// «remind» (the parents who have not answered, once a day) or «cancel» (the offer is taken back).
    func commandOffer(_ op: String, offerId: String, tripId: String) async -> ActivityOfferDone? {
        guard !saving, op == "remind" || op == "cancel" else { return nil }
        saving = true
        defer { saving = false }
        let answer = await run(asAction: true, { try await api.post(ActivityOfferDone.self, "/api/activity-offers", body: ActivityOfferCommand(op: op, offerId: offerId)) })
        await loadOffer(tripId)
        if op == "cancel" { await reload() }
        return answer
    }
}
