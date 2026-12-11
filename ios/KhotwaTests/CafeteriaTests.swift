import XCTest
import UIKit
@testable import Khotwa

final class CafeteriaTests: XCTestCase {
    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    func testBootstrapKeepsTheWalletAndTheBankDetails() throws {
        let boot = try decode(CafeBootstrap.self, Fixtures.cafeBootstrap)
        XCTAssertEqual(boot.students.count, 1)
        let record = boot.students[0]
        XCTAssertEqual(record.balanceMinor, 1250)
        XCTAssertEqual(record.cafeteria.bankName, "البنك الأهلي")
        XCTAssertEqual(record.cafeteria.iban, "SA0380000000608010167519")
        XCTAssertTrue(record.cafeteria.isActive)
        XCTAssertTrue(record.purchasesAllowed)
        XCTAssertEqual(record.allowedItemIds, ["i1"])
        XCTAssertEqual(record.id, "c1c1c1c1-0000-4000-8000-000000000001:s1")
    }

    func testMenuAndHistory() throws {
        let menu = try decode(MenuList.self, Fixtures.cafeMenu)
        XCTAssertEqual(menu.menu.map { $0.priceMinor }, [350, 200])
        let history = try decode(CafeHistory.self, Fixtures.cafeHistory)
        XCTAssertEqual(history.ledger.count, 2)
        XCTAssertEqual(history.ledger[0].amountMinor, -200)
        XCTAssertEqual(history.transfers.map { $0.status }, ["approved", "pending"])
        XCTAssertEqual(history.transfers[0].bankReference, "REF12345")
        XCTAssertEqual(history.alerts[0].dayKey, "2026-12-08")
    }

    func testInbox() throws {
        let list = try decode(InboxList.self, Fixtures.inboxList)
        XCTAssertEqual(list.unread, 1)
        XCTAssertEqual(list.items.count, 2)
        XCTAssertFalse(list.items[0].read)
        XCTAssertEqual(list.items[0].priority, "important")
        let detail = try decode(InboxDetail.self, Fixtures.inboxDetail)
        XCTAssertTrue(detail.item.body.contains("7:20"))
    }

    func testMoneyIsShownInRiyalsWithLatinDigits() {
        XCTAssertEqual(Money.amount(0), "0.00")
        XCTAssertEqual(Money.amount(5), "0.05")
        XCTAssertEqual(Money.amount(1250), "12.50")
        XCTAssertEqual(Money.amount(-200), "-2.00")
        XCTAssertEqual(Money.plain(300), "3")
        XCTAssertEqual(Money.plain(750), "7.5")
        XCTAssertEqual(Money.plain(1225), "12.25")
        XCTAssertEqual(Money.plain(1205), "12.05")
        let ar = LanguageStore()
        ar.language = .ar
        XCTAssertEqual(Money.text(1250, ar), "12.50 ر.س")
        ar.language = .en
        XCTAssertEqual(Money.text(1250, ar), "SAR 12.50")
    }

    func testLimitsAreReadTheWayTheWebsiteReadsThem() {
        XCTAssertEqual(Money.parseRiyals("7"), 7)
        XCTAssertEqual(Money.parseRiyals("7.5"), 7.5)
        XCTAssertEqual(Money.parseRiyals("7,5"), 7.5)
        XCTAssertEqual(Money.parseRiyals(" 10 "), 10)
        XCTAssertEqual(Money.parseRiyals("٣"), 3)
        XCTAssertEqual(Money.parseRiyals("١٢٫٥"), 12.5)
        XCTAssertNil(Money.parseRiyals(""))
        XCTAssertNil(Money.parseRiyals("abc"))
        XCTAssertNil(Money.parseRiyals("-3"))
        XCTAssertNil(Money.parseRiyals("1.234"))
        XCTAssertNil(Money.parseRiyals("1000"))
    }

    func testTheCardIsAQRPicture() {
        let image = QRCode.image("khotwa-test-token")
        XCTAssertNotNil(image)
        XCTAssertGreaterThan(image?.size.width ?? 0, 100)
    }

    func testABigReceiptPictureIsShrunkUnderTheServersLimit() throws {
        let size = CGSize(width: 3000, height: 6000)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let big = UIGraphicsImageRenderer(size: size, format: format).image { context in
            for stripe in 0..<60 {
                UIColor(hue: CGFloat(stripe) / 60, saturation: 0.8, brightness: 0.9, alpha: 1).setFill()
                context.fill(CGRect(x: 0, y: CGFloat(stripe) * 100, width: 3000, height: 100))
            }
        }
        let data = try XCTUnwrap(big.pngData())
        let file = try XCTUnwrap(ReceiptFile.picture(data))
        XCTAssertEqual(file.mime, "image/jpeg")
        XCTAssertLessThan(file.data.count, ReceiptFile.maxBytes)
        let small = try XCTUnwrap(UIImage(data: file.data))
        XCTAssertLessThanOrEqual(max(small.size.width, small.size.height), 2001)
        XCTAssertNil(ReceiptFile.picture(Data("not a picture".utf8)))
    }

    func testRiyadhDayMovesAfterMidnightRiyadh() {
        // 21:30 UTC is 00:30 the next day in Riyadh.
        XCTAssertEqual(DateText.riyadhDay(fromISO: "2026-12-09T21:30:00.000Z"), "2026-12-10")
        XCTAssertEqual(DateText.riyadhDay(fromISO: "2026-12-10T08:15:00.000Z"), "2026-12-10")
        XCTAssertEqual(DateText.clock(fromISO: "2026-12-09T21:30:00.000Z"), "00:30")
        XCTAssertEqual(DateText.riyadhDay(fromISO: "2026-12-10"), "2026-12-10")
    }
}
