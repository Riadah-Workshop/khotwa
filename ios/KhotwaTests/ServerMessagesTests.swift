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

    func testTheSchoolDayAndLeaveTimeAnswersComeInEnglish() {
        let lang = TestLanguage.make(.en, for: self)
        let dayOff = APIError.rejected("لا يمكن طلب استئذان ليوم عطلة (الجمعة والسبت والإجازات الرسمية). اختر يوم دراسة", problem: "school_day")
        XCTAssertEqual(dayOff.message(lang), "A leave request cannot be made for a day off (Friday, Saturday or an official holiday). Choose a school day.")
        let outside = APIError.rejected("وقت الاستئذان يجب أن يكون أثناء الدوام المدرسي", problem: "out_of_hours")
        XCTAssertEqual(outside.message(lang), "The time of the leave must be during school hours.")
        let gone = APIError.rejected("وقت الاستئذان لليوم قد مضى. اختر وقتًا لاحقًا أو يومًا آخر", problem: "time_past")
        XCTAssertEqual(gone.message(lang), "That time has already passed today. Choose a later time or another day.")
        let none = APIError.rejected("اختر وقت خروج الابن (مثل 10:30)", problem: "time")
        XCTAssertEqual(none.message(lang), "Choose the time your child leaves (for example 10:30).")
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
