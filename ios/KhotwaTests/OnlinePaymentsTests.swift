import XCTest
@testable import Khotwa

@MainActor
final class OnlinePaymentsTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    func testBootstrapWithoutTheFlagStillDecodes() throws {
        let boot = try decode(CafeBootstrap.self, Fixtures.cafeBootstrap)
        XCTAssertNil(boot.onlineTopup, "an older server says nothing about online payment")
    }

    func testTheServersFlagIsRead() throws {
        let json = #"{"students":[],"onlineTopup":{"enabled":true,"mode":"test","minMinor":1000,"maxMinor":100000}}"#
        let boot = try decode(CafeBootstrap.self, json)
        XCTAssertEqual(boot.onlineTopup, OnlineTopupConfig(enabled: true, mode: "test", minMinor: 1000, maxMinor: 100000))
        XCTAssertEqual(boot.onlineTopup?.isTest, true)
        let off = try decode(CafeBootstrap.self, #"{"students":[],"onlineTopup":{"enabled":false,"mode":null,"minMinor":1000,"maxMinor":100000}}"#)
        XCTAssertEqual(off.onlineTopup?.enabled, false)
        XCTAssertEqual(off.onlineTopup?.isTest, false)
    }

    func testAPaymentAndItsList() throws {
        let json = #"""
        {"payments":[{"id":"11111111-2222-4333-8444-555555555555","status":"paid","amountMinor":5000,"createdAt":"2026-12-13T10:00:00.000Z","paidAt":"2026-12-13T10:02:00.000Z","text":{"ar":"تم الدفع وأُضيف الرصيد","en":"Paid and added to the balance"},"checkoutUrl":"","verified":true}]}
        """#
        let list = try decode(OnlinePaymentList.self, json)
        XCTAssertEqual(list.payments.count, 1)
        XCTAssertEqual(list.payments[0].status, "paid")
        XCTAssertEqual(list.payments[0].amountMinor, 5000)
        XCTAssertEqual(list.payments[0].text.en, "Paid and added to the balance")
        XCTAssertTrue(list.payments[0].verified)
        let started = try decode(TopupStarted.self, #"{"ok":true,"id":"abc","url":"https://checkout.moyasar.com/invoices/inv_1"}"#)
        XCTAssertEqual(started.id, "abc")
    }

    func testOnlyTheProvidersOwnPageIsOpened() {
        XCTAssertNotNil(OnlinePayments.checkoutURL("https://checkout.moyasar.com/invoices/inv_1"))
        XCTAssertNotNil(OnlinePayments.checkoutURL("https://moyasar.com/pay"))
        for bad in ["http://checkout.moyasar.com/x", "https://evil.example.com/pay", "https://moyasar.com.evil.example/pay", "https://user:pass@checkout.moyasar.com/x", "javascript:alert(1)", "khotwa://pay", "", "not a url"] {
            XCTAssertNil(OnlinePayments.checkoutURL(bad), bad)
        }
    }

    func testAmountsAreHalalasWithoutFloatingPoint() {
        XCTAssertEqual(OnlinePayments.minor(from: "50"), 5000)
        XCTAssertEqual(OnlinePayments.minor(from: "75.5"), 7550)
        XCTAssertEqual(OnlinePayments.minor(from: "75.50"), 7550)
        XCTAssertEqual(OnlinePayments.minor(from: " 20 "), 2000)
        XCTAssertEqual(OnlinePayments.minor(from: "٥٠"), 5000)
        XCTAssertEqual(OnlinePayments.minor(from: "50,5"), 5050)
        XCTAssertEqual(OnlinePayments.minor(from: "1000"), 100000)
        XCTAssertEqual(OnlinePayments.minor(from: "10.30"), 1030)
        for bad in ["", "abc", "-50", "1e3", "50.555", "5 0", "1234567", "."] {
            XCTAssertNil(OnlinePayments.minor(from: bad), bad)
        }
    }

    func testTheParentIsToldWhatHappened() {
        let lang = TestLanguage.make(.en, for: self)
        func payment(_ status: String) -> OnlinePayment {
            OnlinePayment(id: "1", status: status, amountMinor: 5000, createdAt: "", paidAt: "", text: OnlinePaymentText(ar: "", en: ""), checkoutUrl: "", verified: true)
        }
        XCTAssertTrue(OnlinePayments.outcome(payment("paid"), lang).contains("added to the balance"))
        XCTAssertTrue(OnlinePayments.outcome(payment("failed"), lang).contains("Nothing was added"))
        XCTAssertTrue(OnlinePayments.outcome(payment("review"), lang).contains("reviewed"))
        XCTAssertTrue(OnlinePayments.outcome(payment("refunded"), lang).contains("returned"))
        XCTAssertTrue(OnlinePayments.outcome(payment("created"), lang).contains("not confirmed yet"), "waiting is never reported as paid")
        XCTAssertTrue(OnlinePayments.outcome(nil, lang).contains("not confirmed yet"), "no answer is never reported as paid")
        XCTAssertEqual(OnlinePayments.tone("paid"), .green)
        XCTAssertEqual(OnlinePayments.tone("created"), .amber)
        XCTAssertEqual(OnlinePayments.tone("failed"), .slate)
    }
}
