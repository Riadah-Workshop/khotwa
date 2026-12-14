import XCTest
@testable import Khotwa

@MainActor
final class ServerMessagesTests: XCTestCase {
    func testKnownServerSentencesComeInEnglishWhenTheAppIsInEnglish() {
        let lang = TestLanguage.make(.en, for: self)
        let past = APIError.rejected("لا يمكن طلب استئذان لتاريخ مضى", problem: "past")
        XCTAssertEqual(past.message(lang), "A leave request cannot be made for a date that has passed.")
        XCTAssertEqual(APIError.refused("غير مصرح").message(lang), "This account is not allowed to do this.")
    }

    func testTheReasonCodeAfterAnOriginRefusalIsKept() {
        let lang = TestLanguage.make(.en, for: self)
        let refused = APIError.refused("طلب غير مسموح (origin_not_allowed)")
        XCTAssertEqual(refused.message(lang), "The school's server did not accept this request. (origin_not_allowed)")
        XCTAssertEqual(APIError.refused("طلب غير مسموح").message(lang), "The school's server did not accept this request.")
    }

    func testArabicStaysArabicAndUnknownTextIsNotChanged() {
        let arabic = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(APIError.refused("طلب غير مسموح").message(arabic), "طلب غير مسموح")
        let english = TestLanguage.make(.en, for: self)
        XCTAssertEqual(APIError.rejected("جملة جديدة من الخادم", problem: nil).message(english), "جملة جديدة من الخادم")
        XCTAssertEqual(APIError.refused(nil).message(english), "This could not be done.")
    }
}
