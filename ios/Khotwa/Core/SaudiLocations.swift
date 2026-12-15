import Foundation

// The regions and cities a school can be in. A copy of lib/saudi-locations.ts: scripts/test-ios-app.mjs reads both and fails when they differ.

struct SaudiCity: Equatable, Identifiable {
    let id: String
    let ar: String
    let en: String
}

struct SaudiRegion: Equatable, Identifiable {
    let id: String
    let ar: String
    let en: String
    let cities: [SaudiCity]
}

enum SaudiLocations {
    static let regions: [SaudiRegion] = [
        SaudiRegion(id: "riyadh", ar: "منطقة الرياض", en: "Riyadh Region", cities: [
            SaudiCity(id: "riyadh", ar: "الرياض", en: "Riyadh"),
            SaudiCity(id: "diriyah", ar: "الدرعية", en: "Diriyah"),
            SaudiCity(id: "al-kharj", ar: "الخرج", en: "Al Kharj"),
            SaudiCity(id: "al-dawadmi", ar: "الدوادمي", en: "Al Dawadmi"),
            SaudiCity(id: "al-majmaah", ar: "المجمعة", en: "Al Majmaah"),
            SaudiCity(id: "al-quwayiyah", ar: "القويعية", en: "Al Quwayiyah"),
            SaudiCity(id: "wadi-al-dawasir", ar: "وادي الدواسر", en: "Wadi Al Dawasir"),
            SaudiCity(id: "al-aflaj", ar: "الأفلاج", en: "Al Aflaj"),
            SaudiCity(id: "az-zulfi", ar: "الزلفي", en: "Az Zulfi"),
            SaudiCity(id: "shaqra", ar: "شقراء", en: "Shaqra"),
            SaudiCity(id: "hawtat-bani-tamim", ar: "حوطة بني تميم", en: "Hawtat Bani Tamim"),
            SaudiCity(id: "afif", ar: "عفيف", en: "Afif"),
            SaudiCity(id: "as-sulayyil", ar: "السليل", en: "As Sulayyil"),
            SaudiCity(id: "rumah", ar: "رماح", en: "Rumah"),
            SaudiCity(id: "thadiq", ar: "ثادق", en: "Thadiq"),
            SaudiCity(id: "al-hariq", ar: "الحريق", en: "Al Hariq"),
            SaudiCity(id: "marrat", ar: "مرات", en: "Marrat"),
        ]),
        SaudiRegion(id: "makkah", ar: "منطقة مكة المكرمة", en: "Makkah Region", cities: [
            SaudiCity(id: "makkah", ar: "مكة المكرمة", en: "Makkah"),
            SaudiCity(id: "jeddah", ar: "جدة", en: "Jeddah"),
            SaudiCity(id: "taif", ar: "الطائف", en: "Taif"),
            SaudiCity(id: "rabigh", ar: "رابغ", en: "Rabigh"),
            SaudiCity(id: "al-qunfudhah", ar: "القنفذة", en: "Al Qunfudhah"),
            SaudiCity(id: "al-lith", ar: "الليث", en: "Al Lith"),
            SaudiCity(id: "khulais", ar: "خليص", en: "Khulais"),
            SaudiCity(id: "al-jumum", ar: "الجموم", en: "Al Jumum"),
            SaudiCity(id: "al-kamil", ar: "الكامل", en: "Al Kamil"),
            SaudiCity(id: "bahrah", ar: "بحرة", en: "Bahrah"),
            SaudiCity(id: "turbah", ar: "تربة", en: "Turbah"),
            SaudiCity(id: "ranyah", ar: "رنية", en: "Ranyah"),
            SaudiCity(id: "al-khurmah", ar: "الخرمة", en: "Al Khurmah"),
            SaudiCity(id: "adham", ar: "أضم", en: "Adham"),
        ]),
        SaudiRegion(id: "madinah", ar: "منطقة المدينة المنورة", en: "Madinah Region", cities: [
            SaudiCity(id: "madinah", ar: "المدينة المنورة", en: "Madinah"),
            SaudiCity(id: "yanbu", ar: "ينبع", en: "Yanbu"),
            SaudiCity(id: "al-ula", ar: "العلا", en: "Al Ula"),
            SaudiCity(id: "badr", ar: "بدر", en: "Badr"),
            SaudiCity(id: "khaybar", ar: "خيبر", en: "Khaybar"),
            SaudiCity(id: "mahd-adh-dhahab", ar: "المهد", en: "Mahd Adh Dhahab"),
            SaudiCity(id: "al-hanakiyah", ar: "الحناكية", en: "Al Hanakiyah"),
            SaudiCity(id: "al-ais", ar: "العيص", en: "Al Ais"),
            SaudiCity(id: "wadi-al-fara", ar: "وادي الفرع", en: "Wadi Al Fara"),
        ]),
        SaudiRegion(id: "eastern", ar: "المنطقة الشرقية", en: "Eastern Province", cities: [
            SaudiCity(id: "dammam", ar: "الدمام", en: "Dammam"),
            SaudiCity(id: "al-khobar", ar: "الخبر", en: "Al Khobar"),
            SaudiCity(id: "dhahran", ar: "الظهران", en: "Dhahran"),
            SaudiCity(id: "qatif", ar: "القطيف", en: "Qatif"),
            SaudiCity(id: "jubail", ar: "الجبيل", en: "Jubail"),
            SaudiCity(id: "al-ahsa", ar: "الأحساء", en: "Al Ahsa"),
            SaudiCity(id: "hofuf", ar: "الهفوف", en: "Hofuf"),
            SaudiCity(id: "al-mubarraz", ar: "المبرز", en: "Al Mubarraz"),
            SaudiCity(id: "hafar-al-batin", ar: "حفر الباطن", en: "Hafar Al Batin"),
            SaudiCity(id: "abqaiq", ar: "بقيق", en: "Abqaiq"),
            SaudiCity(id: "ras-tanura", ar: "رأس تنورة", en: "Ras Tanura"),
            SaudiCity(id: "khafji", ar: "الخفجي", en: "Khafji"),
            SaudiCity(id: "nuayriyah", ar: "النعيرية", en: "Nuayriyah"),
            SaudiCity(id: "qaryat-al-ulya", ar: "قرية العليا", en: "Qaryat Al Ulya"),
            SaudiCity(id: "safwa", ar: "صفوى", en: "Safwa"),
            SaudiCity(id: "saihat", ar: "سيهات", en: "Saihat"),
            SaudiCity(id: "tarout", ar: "تاروت", en: "Tarout"),
            SaudiCity(id: "al-uyun", ar: "العيون", en: "Al Uyun"),
            SaudiCity(id: "salwa", ar: "سلوى", en: "Salwa"),
            SaudiCity(id: "darin", ar: "دارين", en: "Darin"),
        ]),
        SaudiRegion(id: "qassim", ar: "منطقة القصيم", en: "Qassim Region", cities: [
            SaudiCity(id: "buraydah", ar: "بريدة", en: "Buraydah"),
            SaudiCity(id: "unaizah", ar: "عنيزة", en: "Unaizah"),
            SaudiCity(id: "ar-rass", ar: "الرس", en: "Ar Rass"),
            SaudiCity(id: "al-bukayriyah", ar: "البكيرية", en: "Al Bukayriyah"),
            SaudiCity(id: "al-badai", ar: "البدائع", en: "Al Badai"),
            SaudiCity(id: "al-mithnab", ar: "المذنب", en: "Al Mithnab"),
            SaudiCity(id: "riyadh-al-khabra", ar: "رياض الخبراء", en: "Riyadh Al Khabra"),
            SaudiCity(id: "al-asyah", ar: "الأسياح", en: "Al Asyah"),
            SaudiCity(id: "uyun-al-jiwa", ar: "عيون الجواء", en: "Uyun Al Jiwa"),
            SaudiCity(id: "ash-shimasiyah", ar: "الشماسية", en: "Ash Shimasiyah"),
            SaudiCity(id: "an-nabhaniyah", ar: "النبهانية", en: "An Nabhaniyah"),
        ]),
        SaudiRegion(id: "asir", ar: "منطقة عسير", en: "Asir Region", cities: [
            SaudiCity(id: "abha", ar: "أبها", en: "Abha"),
            SaudiCity(id: "khamis-mushait", ar: "خميس مشيط", en: "Khamis Mushait"),
            SaudiCity(id: "bisha", ar: "بيشة", en: "Bisha"),
            SaudiCity(id: "muhayil-asir", ar: "محايل عسير", en: "Muhayil Asir"),
            SaudiCity(id: "al-namas", ar: "النماص", en: "Al Namas"),
            SaudiCity(id: "balqarn", ar: "بلقرن", en: "Balqarn"),
            SaudiCity(id: "dhahran-al-janub", ar: "ظهران الجنوب", en: "Dhahran Al Janub"),
            SaudiCity(id: "sarat-abidah", ar: "سراة عبيدة", en: "Sarat Abidah"),
            SaudiCity(id: "ahad-rufaydah", ar: "أحد رفيدة", en: "Ahad Rufaydah"),
            SaudiCity(id: "rijal-almaa", ar: "رجال ألمع", en: "Rijal Almaa"),
            SaudiCity(id: "tathlith", ar: "تثليث", en: "Tathlith"),
            SaudiCity(id: "al-majardah", ar: "المجاردة", en: "Al Majardah"),
            SaudiCity(id: "tanumah", ar: "تنومة", en: "Tanumah"),
            SaudiCity(id: "bariq", ar: "بارق", en: "Bariq"),
        ]),
        SaudiRegion(id: "tabuk", ar: "منطقة تبوك", en: "Tabuk Region", cities: [
            SaudiCity(id: "tabuk", ar: "تبوك", en: "Tabuk"),
            SaudiCity(id: "duba", ar: "ضباء", en: "Duba"),
            SaudiCity(id: "al-wajh", ar: "الوجه", en: "Al Wajh"),
            SaudiCity(id: "umluj", ar: "أملج", en: "Umluj"),
            SaudiCity(id: "haql", ar: "حقل", en: "Haql"),
            SaudiCity(id: "tayma", ar: "تيماء", en: "Tayma"),
            SaudiCity(id: "al-bad", ar: "البدع", en: "Al Bad"),
        ]),
        SaudiRegion(id: "hail", ar: "منطقة حائل", en: "Hail Region", cities: [
            SaudiCity(id: "hail", ar: "حائل", en: "Hail"),
            SaudiCity(id: "baqaa", ar: "بقعاء", en: "Baqaa"),
            SaudiCity(id: "al-ghazalah", ar: "الغزالة", en: "Al Ghazalah"),
            SaudiCity(id: "ash-shinan", ar: "الشنان", en: "Ash Shinan"),
            SaudiCity(id: "as-sulaymi", ar: "السليمي", en: "As Sulaymi"),
            SaudiCity(id: "ash-shamli", ar: "الشملي", en: "Ash Shamli"),
            SaudiCity(id: "mawqaq", ar: "موقق", en: "Mawqaq"),
        ]),
        SaudiRegion(id: "northern", ar: "منطقة الحدود الشمالية", en: "Northern Borders Region", cities: [
            SaudiCity(id: "arar", ar: "عرعر", en: "Arar"),
            SaudiCity(id: "rafha", ar: "رفحاء", en: "Rafha"),
            SaudiCity(id: "turaif", ar: "طريف", en: "Turaif"),
            SaudiCity(id: "al-uwayqilah", ar: "العويقيلة", en: "Al Uwayqilah"),
        ]),
        SaudiRegion(id: "jazan", ar: "منطقة جازان", en: "Jazan Region", cities: [
            SaudiCity(id: "jazan", ar: "جازان", en: "Jazan"),
            SaudiCity(id: "sabya", ar: "صبيا", en: "Sabya"),
            SaudiCity(id: "abu-arish", ar: "أبو عريش", en: "Abu Arish"),
            SaudiCity(id: "samtah", ar: "صامطة", en: "Samtah"),
            SaudiCity(id: "baish", ar: "بيش", en: "Baish"),
            SaudiCity(id: "al-ardah", ar: "العارضة", en: "Al Ardah"),
            SaudiCity(id: "ahad-al-masarihah", ar: "أحد المسارحة", en: "Ahad Al Masarihah"),
            SaudiCity(id: "farasan", ar: "فرسان", en: "Farasan"),
            SaudiCity(id: "ad-darb", ar: "الدرب", en: "Ad Darb"),
            SaudiCity(id: "ar-rayth", ar: "الريث", en: "Ar Rayth"),
            SaudiCity(id: "fayfa", ar: "فيفاء", en: "Fayfa"),
            SaudiCity(id: "damad", ar: "ضمد", en: "Damad"),
            SaudiCity(id: "al-aidabi", ar: "العيدابي", en: "Al Aidabi"),
        ]),
        SaudiRegion(id: "najran", ar: "منطقة نجران", en: "Najran Region", cities: [
            SaudiCity(id: "najran", ar: "نجران", en: "Najran"),
            SaudiCity(id: "sharurah", ar: "شرورة", en: "Sharurah"),
            SaudiCity(id: "hubuna", ar: "حبونا", en: "Hubuna"),
            SaudiCity(id: "badr-al-janub", ar: "بدر الجنوب", en: "Badr Al Janub"),
            SaudiCity(id: "yadamah", ar: "يدمة", en: "Yadamah"),
            SaudiCity(id: "thar", ar: "ثار", en: "Thar"),
            SaudiCity(id: "khubash", ar: "خباش", en: "Khubash"),
        ]),
        SaudiRegion(id: "bahah", ar: "منطقة الباحة", en: "Al Bahah Region", cities: [
            SaudiCity(id: "al-bahah", ar: "الباحة", en: "Al Bahah"),
            SaudiCity(id: "baljurashi", ar: "بلجرشي", en: "Baljurashi"),
            SaudiCity(id: "al-mandaq", ar: "المندق", en: "Al Mandaq"),
            SaudiCity(id: "al-makhwah", ar: "المخواة", en: "Al Makhwah"),
            SaudiCity(id: "qilwah", ar: "قلوة", en: "Qilwah"),
            SaudiCity(id: "al-aqiq", ar: "العقيق", en: "Al Aqiq"),
            SaudiCity(id: "al-qura", ar: "القرى", en: "Al Qura"),
            SaudiCity(id: "al-hajrah", ar: "الحجرة", en: "Al Hajrah"),
        ]),
        SaudiRegion(id: "jouf", ar: "منطقة الجوف", en: "Al Jouf Region", cities: [
            SaudiCity(id: "sakaka", ar: "سكاكا", en: "Sakaka"),
            SaudiCity(id: "qurayyat", ar: "القريات", en: "Qurayyat"),
            SaudiCity(id: "dumat-al-jandal", ar: "دومة الجندل", en: "Dumat Al Jandal"),
            SaudiCity(id: "tabarjal", ar: "طبرجل", en: "Tabarjal"),
        ]),
    ]

    static func region(_ id: String) -> SaudiRegion? { regions.first { $0.id == id } }

    static func city(_ regionId: String, _ cityId: String) -> SaudiCity? { region(regionId)?.cities.first { $0.id == cityId } }

    static func valid(region: String, city: String) -> Bool { city.isEmpty ? false : self.city(region, city) != nil }
}
