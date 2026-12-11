import XCTest
@testable import Khotwa

@MainActor
final class CafeStaffTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func loadedStore() throws -> CafeStaffStore {
        let store = CafeStaffStore()
        store.data = try decode(StaffBootstrap.self, Fixtures.staffBootstrap)
        store.selectedCafeId = "c1c1c1c1-0000-4000-8000-000000000001"
        return store
    }

    func testBootstrapDecodes() throws {
        let boot = try decode(StaffBootstrap.self, Fixtures.staffBootstrap)
        XCTAssertEqual(boot.cafeterias.map { $0.name }, ["مقصف المدرسة"])
        XCTAssertEqual(boot.menu.count, 4)
        XCTAssertEqual(boot.transfers[0].bankReference, "REF12345")
        XCTAssertEqual(boot.role, "fushati_agent")
        XCTAssertEqual(boot.mustChangePassword, false)
    }

    func testPermissionsDecideWhatThePersonMayDo() throws {
        let store = try loadedStore()
        XCTAssertTrue(store.can("pos"))
        XCTAssertTrue(store.can("transfers_review"))
        XCTAssertFalse(store.can("menu_manage"))
        XCTAssertFalse(store.can("inventory_manage"))
        XCTAssertFalse(store.can("reports"))
    }

    func testOnlyTheChosenCafeteriasMenuAndTransfersShow() throws {
        let store = try loadedStore()
        XCTAssertEqual(store.menu.map { $0.id }, ["i1", "i2", "i3"])
        XCTAssertEqual(store.pendingTransfers.map { $0.id }, ["t1"])
    }

    func testAProductWaitingForAPriceIsNeverSold() throws {
        let store = try loadedStore()
        let waiting = store.menu.first(where: { $0.id == "i3" })
        XCTAssertEqual(waiting?.waitingForPrice, true)
        XCTAssertEqual(waiting?.sellable, false)
        XCTAssertEqual(store.menu.first(where: { $0.id == "i1" })?.sellable, true)
    }

    func testStockStates() throws {
        let store = try loadedStore()
        XCTAssertEqual(store.menu.first(where: { $0.id == "i1" })?.stockState, "low")
        XCTAssertEqual(store.menu.first(where: { $0.id == "i2" })?.stockState, "untracked")
    }

    func testTheTillOffersOnlyWhatTheParentAllows() throws {
        let store = try loadedStore()
        store.lookup = try decode(CardLookup.self, Fixtures.cardLookup)
        XCTAssertEqual(store.sellable.map { $0.id }, ["i1"])
        XCTAssertEqual(store.lookup?.leftToday, 150)
        XCTAssertEqual(store.lookup?.absentToday, false)
    }

    func testTheCartAddsUpAndIsCapped() throws {
        let store = try loadedStore()
        let juice = try XCTUnwrap(store.menu.first(where: { $0.id == "i1" }))
        store.setQuantity(juice, 2)
        XCTAssertEqual(store.cartTotal, 700)
        XCTAssertEqual(store.cartCount, 2)
        store.setQuantity(juice, 99)
        XCTAssertEqual(store.cart["i1"], 20)
        store.setQuantity(juice, 0)
        XCTAssertTrue(store.cart.isEmpty)
    }

    func testSalesAreCountedPerRiyadhDayAndMonth() throws {
        let store = try loadedStore()
        let day = store.sales(on: "2026-12-10")
        XCTAssertEqual(day.count, 2)
        XCTAssertEqual(day.total, 1300)
        let month = store.sales(inMonthOf: "2026-12-10")
        XCTAssertEqual(month.count, 3)
        XCTAssertEqual(month.total, 1900)
    }

    func testLookupBalancesAndSaleDecode() throws {
        let found = try decode(CardLookup.self, Fixtures.cardLookup)
        XCTAssertEqual(found.student.name, "سارة أحمد")
        XCTAssertEqual(found.balanceMinor, 1250)
        let list = try decode(BalanceList.self, Fixtures.balanceList)
        XCTAssertEqual(list.accounts[0].studentName, "سارة أحمد")
        let done = try decode(PurchaseDone.self, Fixtures.purchaseDone)
        XCTAssertEqual(done.totalMinor, 350)
        XCTAssertEqual(done.balanceMinor, 900)
    }

    func testTheSaleRequestIsWhatTheRouteReads() throws {
        let body = OpBody(op: "purchase", data: PurchaseData(requestId: "r1", token: "t", cafeteriaId: "c1", items: [PurchaseLine(id: "i1", quantity: 2)]))
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any]
        XCTAssertEqual(json?["op"] as? String, "purchase")
        let data = json?["data"] as? [String: Any]
        XCTAssertEqual(data?["requestId"] as? String, "r1")
        XCTAssertEqual(data?["cafeteriaId"] as? String, "c1")
        XCTAssertEqual((data?["items"] as? [[String: Any]])?.first?["quantity"] as? Int, 2)
    }

    func testCategoriesShowInEnglishWhenAsked() {
        let lang = LanguageStore()
        lang.language = .en
        XCTAssertEqual(FushatiCategory.label("مشروبات", lang), "Drinks")
        XCTAssertEqual(FushatiCategory.label("شيء آخر", lang), "شيء آخر")
        lang.language = .ar
        XCTAssertEqual(FushatiCategory.label("مشروبات", lang), "مشروبات")
    }
}
