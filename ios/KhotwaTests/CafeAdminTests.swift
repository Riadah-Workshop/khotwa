import XCTest
@testable import Khotwa

/// The cafeteria administrator's side: staff and temporary passwords, the short name, presence, the subscription and the stock desk.
/// The stock rules are checked against the website's own functions (app/fushati/stock-ui.ts) with one shared table; scripts/test-ios-app.mjs runs the same table through the website's code.
@MainActor
final class CafeAdminTests: XCTestCase {
    private let c1 = "c1c1c1c1-0000-4000-8000-000000000001"
    private let c2 = "c2c2c2c2-0000-4000-8000-000000000002"

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func json<T: Encodable>(_ value: T) throws -> [String: Any] {
        (try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any]) ?? [:]
    }

    private func administrator() throws -> CafeStaffStore {
        let store = CafeStaffStore()
        store.data = try decode(StaffBootstrap.self, adminBootstrap)
        store.selectedCafeId = c1
        return store
    }

    private func user(_ store: CafeStaffStore, _ id: String) throws -> CafeUser {
        try XCTUnwrap((store.data?.users ?? []).first(where: { $0.id == id }))
    }

    // MARK: What an administrator sees

    func testAnAdministratorsBootstrapCarriesHisStaffAndTheShortName() throws {
        let store = try administrator()
        XCTAssertTrue(store.administers)
        XCTAssertEqual(store.cafe?.title, "مقصف البنين (مقصف المدرسة)")
        XCTAssertEqual(store.cafes[1].title, "مقصف البنات")
        XCTAssertEqual(store.administeredCafes.map { $0.id }, [c1, c2])
    }

    func testTheStaffOfTheChosenCafeteriaWorkingOnesFirstThenByName() throws {
        let store = try administrator()
        XCTAssertEqual(store.staff.map { $0.id }, ["u5", "u2", "u3"])
        XCTAssertEqual(store.colleagues.map { $0.id }, ["u1"])
        store.selectedCafeId = c2
        XCTAssertEqual(store.staff.map { $0.id }, ["u5", "u4"])
    }

    func testPermissionsAndCafeteriasOfOneAgent() throws {
        let store = try administrator()
        XCTAssertEqual(store.permissions(of: try user(store, "u2")), ["pos", "menu_propose"])
        XCTAssertEqual(store.cafeteriaIds(of: try user(store, "u5")), [c1, c2])
        store.selectedCafeId = c2
        XCTAssertEqual(store.permissions(of: try user(store, "u5")), ["sales_view"])
    }

    func testAnAgentIsNeverShownTheAdministration() throws {
        let store = CafeStaffStore()
        store.data = try decode(StaffBootstrap.self, Fixtures.staffBootstrap)
        store.selectedCafeId = "c1c1c1c1-0000-4000-8000-000000000001"
        XCTAssertFalse(store.administers)
        XCTAssertTrue(store.staff.isEmpty)
        XCTAssertTrue(store.administeredCafes.isEmpty)
    }

    func testTheCallNumberIsTheContactPhoneOrTheMobileHeSignsInWith() throws {
        let store = try administrator()
        XCTAssertEqual(try user(store, "u2").callNumber, "+966512345678")
        XCTAssertEqual(try user(store, "u5").callNumber, "+966598765432")
        XCTAssertEqual(try user(store, "u3").callNumber, "", "an ID number is never a phone")
        XCTAssertTrue(try user(store, "u3").waitingForFirstSignIn)
        XCTAssertFalse(try user(store, "u3").isActive)
    }

    // MARK: The sign-in number and the phone, the website's rules (lib/fushati/identifiers.ts)

    func testWhatCountsAsASignInNumber() {
        for good in ["0512345678", "+966512345678", "966512345678", "05-1234 5678", "(0512) 345678", "1234567890", "2234567890", "٠٥١٢٣٤٥٦٧٨"] {
            XCTAssertTrue(StaffIdentity.isLogin(good), good)
        }
        for bad in ["", "05123", "3234567890", "051234567890", "0412345678", "abc", "12345678901"] {
            XCTAssertFalse(StaffIdentity.isLogin(bad), bad)
        }
    }

    func testTheContactPhoneIsMadeInternational() {
        XCTAssertEqual(StaffIdentity.contactPhone("0512345678"), "+966512345678")
        XCTAssertEqual(StaffIdentity.contactPhone("512345678"), "+966512345678")
        XCTAssertEqual(StaffIdentity.contactPhone("+966512345678"), "+966512345678")
        XCTAssertEqual(StaffIdentity.contactPhone("00966512345678"), "+966512345678")
        XCTAssertEqual(StaffIdentity.contactPhone("٠٥١٢٣٤٥٦٧٨"), "+966512345678")
        XCTAssertEqual(StaffIdentity.contactPhone("1234567890"), "")
        XCTAssertEqual(StaffIdentity.contactPhone("123"), "")
    }

    func testTheStoredLoginIsShownAsTheNumber() {
        XCTAssertEqual(StaffIdentity.loginNumber("phone:+966512345678"), "+966512345678")
        XCTAssertEqual(StaffIdentity.loginNumber("iqama:1234567890"), "1234567890")
        XCTAssertEqual(StaffIdentity.loginNumber(nil), "")
    }

    func testOnlyThePermissionsAnAgentCanHoldAreOffered() {
        XCTAssertEqual(CafePermissions.assignable.map { $0.id }, ["pos", "menu_propose", "menu_manage", "inventory_view", "inventory_manage", "sales_view", "balances_view", "transfers_review", "reports"])
        XCTAssertEqual(CafePermissions.agentDefault, ["pos", "menu_propose"])
        XCTAssertEqual(CafePermissions.clean(["reports", "presence_view", "pos", "made_up", "pos"]), ["pos", "reports"])
    }

    // MARK: What is sent

    func testANewAgentIsSentWithTheCreateUserFields() throws {
        let body = try json(OpBody(op: "create-user", data: AgentCreate(fullName: "خالد", identifier: "0512345678", phone: nil, cafeteriaIds: [c1], permissions: ["pos"])))
        XCTAssertEqual(body["op"] as? String, "create-user")
        let data = try XCTUnwrap(body["data"] as? [String: Any])
        XCTAssertEqual(data["role"] as? String, "fushati_agent")
        XCTAssertEqual(data["fullName"] as? String, "خالد")
        XCTAssertEqual(data["identifier"] as? String, "0512345678")
        XCTAssertEqual(data["cafeteriaIds"] as? [String], [c1])
        XCTAssertEqual(data["permissions"] as? [String], ["pos"])
        XCTAssertNil(data["phone"], "an empty contact phone is left out")
    }

    func testAnEditSendsOnlyWhatChanged() throws {
        let store = try administrator()
        let khaled = try user(store, "u2")
        XCTAssertNil(store.edit(for: khaled, name: "خالد", phone: "+966512345678", active: true, cafeteriaIds: [c1], permissions: ["menu_propose", "pos"]), "same permissions in another order is no change")
        let renamed = try XCTUnwrap(store.edit(for: khaled, name: "خالد العتيبي", phone: "+966512345678", active: true, cafeteriaIds: [c1], permissions: ["pos", "menu_propose"]))
        let sent = try json(renamed)
        XCTAssertEqual(sent["fullName"] as? String, "خالد العتيبي")
        XCTAssertEqual(Set(sent.keys), ["id", "fullName"])
        let more = try XCTUnwrap(store.edit(for: khaled, name: "خالد", phone: "+966512345678", active: true, cafeteriaIds: [c1], permissions: ["pos", "reports", "menu_propose"]))
        XCTAssertEqual(Set(try json(more).keys), ["id", "permissions"])
        XCTAssertEqual(try json(more)["permissions"] as? [String], ["pos", "menu_propose", "reports"])
        let off = try XCTUnwrap(store.edit(for: khaled, name: "خالد", phone: "+966512345678", active: false, cafeteriaIds: [c1], permissions: ["pos", "menu_propose"]))
        XCTAssertEqual(try json(off)["active"] as? Bool, false)
        let cleared = try XCTUnwrap(store.edit(for: khaled, name: "خالد", phone: "", active: true, cafeteriaIds: [c1], permissions: ["pos", "menu_propose"]))
        XCTAssertEqual(try json(cleared)["phone"] as? String, "")
        let moved = try XCTUnwrap(store.edit(for: khaled, name: "خالد", phone: "+966512345678", active: true, cafeteriaIds: [c1, c2], permissions: ["pos", "menu_propose"]))
        XCTAssertEqual(try json(moved)["cafeteriaIds"] as? [String], [c1, c2])
    }

    func testANumberThatIsNotAMobileIsNeverSentAsAnEdit() throws {
        let store = try administrator()
        XCTAssertNil(store.edit(for: try user(store, "u2"), name: "خالد", phone: "123", active: true, cafeteriaIds: [c1], permissions: ["pos", "menu_propose"]))
    }

    func testResetRemoveAndAliasBodies() throws {
        let reset = try json(OpBody(op: "reset-user", data: UserIdBody(id: "u2")))
        XCTAssertEqual((reset["data"] as? [String: Any])?["id"] as? String, "u2")
        let alias = try json(OpBody(op: "set-alias", data: CafeAliasBody(id: c1, alias: "مقصف البنين")))
        XCTAssertEqual((alias["data"] as? [String: Any])?["alias"] as? String, "مقصف البنين")
    }

    func testTheTemporaryPasswordComesBackOnlyInTheAnswer() throws {
        let made = try decode(AgentCreated.self, #"{"ok":true,"id":"u9","loginIdentifier":"0512345678","temporaryPassword":"Ab3-xxxx-9999"}"#)
        XCTAssertEqual(made.temporaryPassword, "Ab3-xxxx-9999")
        let issued = IssuedPassword(name: "خالد", login: made.loginIdentifier ?? "", password: made.temporaryPassword ?? "")
        XCTAssertEqual(issued.password, "Ab3-xxxx-9999")
        XCTAssertNotEqual(issued, IssuedPassword(name: "خالد", login: "0512345678", password: "Ab3-xxxx-9999"), "every showing is its own (the id differs)")
    }

    // MARK: Presence

    func testPresenceDecodesAndSeparatesInsideFromUnconfirmed() throws {
        let map = try decode(PresenceMap.self, #"""
        {"now":"2026-12-16T08:00:00.000Z","canSetLocation":false,"canEmail":true,"emailAlerts":false,
         "cafeterias":[{"id":"c1c1c1c1-0000-4000-8000-000000000001","name":"مقصف المدرسة","alias":"مقصف البنين","schoolName":"مدرسة","active":true,"latitude":24.7,"longitude":46.7,"radiusM":150,"canManage":true},
                       {"id":"c2c2c2c2-0000-4000-8000-000000000002","name":"مقصف البنات","alias":"","schoolName":"مدرسة","active":true,"latitude":null,"longitude":null,"radiusM":150,"canManage":true}],
         "visits":[{"id":"v1","cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","userId":"u2","name":"خالد","phone":"+966512345678","arrivedAt":"2026-12-16T04:00:00.000Z","leftAt":null,"leaveReason":null,"state":"inside","durationMin":null,"arriveDistanceM":20.5},
                   {"id":"v2","cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","userId":"u5","name":"أحمد","phone":"","arrivedAt":"2026-12-15T04:00:00.000Z","leftAt":null,"leaveReason":null,"state":"unconfirmed","durationMin":null,"arriveDistanceM":10},
                   {"id":"v3","cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","userId":"u2","name":"خالد","phone":"","arrivedAt":"2026-12-14T04:00:00.000Z","leftAt":"2026-12-14T10:30:00.000Z","leaveReason":"left","state":"ended","durationMin":390,"arriveDistanceM":12}]}
        """#)
        XCTAssertEqual(map.visits.filter { $0.isInside }.map { $0.id }, ["v1"])
        XCTAssertEqual(map.visits.filter { $0.isUnconfirmed }.map { $0.id }, ["v2"])
        XCTAssertEqual(map.cafeterias[0].title, "مقصف البنين (مقصف المدرسة)")
        XCTAssertEqual(map.cafeterias[1].title, "مقصف البنات")
        XCTAssertEqual(map.canEmail, true)
        XCTAssertNil(map.cafeterias[1].latitude, "a cafeteria with no location set")
    }

    func testStayLengthsAreReadable() {
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(PresenceText.duration(45, ar), "45 دقيقة")
        XCTAssertEqual(PresenceText.duration(125, ar), "2 س 05 د")
        XCTAssertEqual(PresenceText.duration(nil, ar), "لم يُسجَّل الخروج")
        let en = TestLanguage.make(.en, for: self)
        XCTAssertEqual(PresenceText.duration(125, en), "2 h 05 min")
    }

    func testPresenceBodies() throws {
        let out = try json(OpBody(op: "force-checkout", data: PresenceCheckoutBody(visitId: "v2")))
        XCTAssertEqual((out["data"] as? [String: Any])?["visitId"] as? String, "v2")
        let email = try json(OpBody(op: "set-email-alerts", data: PresenceEmailBody(enabled: true)))
        XCTAssertEqual((email["data"] as? [String: Any])?["enabled"] as? Bool, true)
    }

    // MARK: Subscription (to read)

    func testASubscriptionThatIsSwitchedOffShowsNothingToPay() throws {
        let off = try decode(SubscriptionInfo.self, #"{"role":"fushati_admin","enabled":false}"#)
        XCTAssertFalse(off.enabled)
        XCTAssertNil(off.status)
    }

    func testASubscriptionDecodesWithItsPaymentsAndWordsMatchTheState() throws {
        let info = try decode(SubscriptionInfo.self, #"""
        {"role":"fushati_admin","enabled":true,"today":"2026-12-16",
         "status":{"state":"ending","paidUntil":"2026-12-25","daysLeft":9,"daysOver":null,"graceLeft":null,"notice":true,"tone":"amber"},
         "payments":[{"id":"p1","userId":"u1","adminName":"المدير","plan":"monthly","quantity":1,"priceMinor":10000,"amountMinor":10000,"bankReference":"R1","status":"approved","reviewNote":"","reviewedAt":"2026-11-25T09:00:00.000Z","periodStart":"2026-11-26","periodEnd":"2026-12-25","createdAt":"2026-11-24T09:00:00.000Z"},
                     {"id":"p2","userId":"u1","adminName":"المدير","plan":"monthly","quantity":1,"priceMinor":10000,"amountMinor":10000,"bankReference":"R2","status":"pending","reviewNote":null,"reviewedAt":null,"periodStart":null,"periodEnd":null,"createdAt":"2026-12-15T09:00:00.000Z"}],
         "settings":{"enabled":true,"monthlyMinor":10000,"yearlyMinor":100000,"graceDays":7,"reminderDays":10,"bankName":"بنك","iban":"SA0000000000000000000000","beneficiary":"شركة"},"payBlocked":"pending"}
        """#)
        XCTAssertEqual(info.status?.state, "ending")
        XCTAssertEqual(info.status?.daysLeft, 9)
        XCTAssertEqual(info.payments?.map { $0.status }, ["approved", "pending"])
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(SubscriptionText.state("ending", ar), "ينتهي قريبًا")
        XCTAssertEqual(SubscriptionText.payment("pending", ar), "قيد المراجعة")
        XCTAssertEqual(SubscriptionText.paymentTone("rejected"), .red)
        XCTAssertEqual(SubscriptionText.tone("expired"), .red)
        XCTAssertEqual(SubscriptionText.tone("active"), .green)
    }

    func testTheBankAccountIsNotPartOfWhatTheAppKeeps() {
        let names = Mirror(reflecting: SubscriptionInfo(role: nil, enabled: true, today: nil, status: nil, payments: nil)).children.compactMap { $0.label }
        XCTAssertFalse(names.contains("settings"), "prices and the bank account are not decoded")
    }

    // MARK: The stock desk

    private func stockFixture() throws -> [String: Any] {
        try XCTUnwrap(try JSONSerialization.jsonObject(with: Data(stockFixtureJSON.utf8)) as? [String: Any])
    }

    private func stockItems() throws -> [StockItem] {
        let root = try stockFixture()
        let data = try JSONSerialization.data(withJSONObject: try XCTUnwrap(root["items"]))
        return try JSONDecoder().decode([StockItem].self, from: data)
    }

    func testStockMovesFollowTheWebsitesRulesForEveryKindAndQuantity() throws {
        let rows = try XCTUnwrap(try stockFixture()["moves"] as? [String])
        XCTAssertEqual(rows.count, 112)
        for row in rows {
            let part = row.components(separatedBy: "|")
            let onHand = try XCTUnwrap(Int(part[0]))
            let quantity = try XCTUnwrap(Int(part[2]))
            let after = StockKinds.after(onHand: onHand, kind: part[1], quantity: quantity)
            let problem = StockKinds.problem(onHand: onHand, kind: part[1], quantity: quantity)
            XCTAssertEqual(after.map { String($0) } ?? "-", part[3], row)
            XCTAssertEqual(problem ?? "-", part[4], row)
        }
    }

    func testItemsAreOrderedByWhatNeedsActionFirst() throws {
        let items = try stockItems()
        let expected = try XCTUnwrap(try stockFixture()["sorted"] as? [String])
        XCTAssertEqual(StockKinds.sortedForAttention(items).map { $0.id }, expected)
    }

    func testTheTilesAndTheValueOfTheStock() throws {
        let totals = StockSummary(try stockItems())
        let expected = try XCTUnwrap(try stockFixture()["summary"] as? [String: Int])
        XCTAssertEqual(totals.tracked, expected["tracked"])
        XCTAssertEqual(totals.low, expected["low"])
        XCTAssertEqual(totals.out, expected["out"])
        XCTAssertEqual(totals.untracked, expected["untracked"])
        XCTAssertEqual(totals.valueMinor, expected["valueMinor"])
        XCTAssertEqual(totals.withoutCost, expected["withoutCost"])
    }

    func testHowManyDaysTheStockLasts() throws {
        let items = try stockItems()
        let covers = try XCTUnwrap(try stockFixture()["covers"] as? [[Any]])
        for pair in covers {
            let id = try XCTUnwrap(pair[0] as? String)
            let item = try XCTUnwrap(items.first(where: { $0.id == id }))
            XCTAssertEqual(StockKinds.daysOfCover(item), pair[1] as? Int, id)
        }
    }

    func testACostTypedByAPersonIsReadLikeTheWebsiteReadsIt() throws {
        let costs = try XCTUnwrap(try stockFixture()["costs"] as? [[Any]])
        XCTAssertEqual(costs.count, 11)
        for pair in costs {
            let typed = try XCTUnwrap(pair[0] as? String)
            XCTAssertEqual(StockKinds.costText(typed), pair[1] as? String, typed)
        }
    }

    func testTheStockAnswersDecode() throws {
        let list = try decode(StockItems.self, #"{"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","canManage":true,"items":[{"id":"m1","name":"عصير","category":"مشروبات","priceMinor":350,"active":true,"available":true,"tracked":true,"onHand":3,"threshold":5,"costMinor":null,"updatedAt":"2026-12-10T08:00:00.000Z","sold30d":12,"status":"low"}]}"#)
        XCTAssertTrue(list.canManage)
        XCTAssertNil(list.items[0].costMinor)
        let history = try decode(StockHistory.self, #"{"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","days":30,"movements":[{"id":"s1","menuId":"m1","item":"عصير","delta":-2,"type":"purchase","note":"","unitCostMinor":null,"at":"2026-12-15T07:00:00.000Z","actor":"خالد"}]}"#)
        XCTAssertEqual(history.movements[0].delta, -2)
        let moved = try decode(StockMoved.self, #"{"ok":true,"duplicate":false,"onHand":9,"delta":6}"#)
        XCTAssertEqual(moved.onHand, 9)
        let known = try decode(BarcodeInfo.self, #"{"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","barcode":"6281000000011","found":true,"item":{"id":"m1","name":"عصير","category":"مشروبات","priceMinor":350,"active":true,"available":true,"barcode":"6281000000011","tracked":true,"onHand":3,"threshold":5,"costMinor":200},"can":{"create":true,"price":false,"stock":true,"viewStock":true}}"#)
        XCTAssertEqual(known.item?.onHand, 3)
        XCTAssertFalse(known.can.price)
        let unknown = try decode(BarcodeInfo.self, #"{"cafeteriaId":"c1c1c1c1-0000-4000-8000-000000000001","barcode":"6281000000028","found":false,"item":null,"can":{"create":true,"price":true,"stock":false,"viewStock":false}}"#)
        XCTAssertNil(unknown.item)
        let scanned = try decode(StockScanned.self, #"{"ok":true,"created":true,"pending":true,"id":"m7","name":"كيك","received":0,"onHand":null,"duplicate":false}"#)
        XCTAssertEqual(scanned.pending, true)
        XCTAssertNil(scanned.onHand)
    }

    func testTheStockBodiesCarryTheFieldsTheRouteReads() throws {
        let move = try json(OpBody(op: "move", data: StockMoveBody(menuId: "m1", kind: "receipt", quantity: 6, note: "فاتورة 12", cost: "2.5", requestId: "r1")))
        let moveData = try XCTUnwrap(move["data"] as? [String: Any])
        XCTAssertEqual(Set(moveData.keys), ["menuId", "kind", "quantity", "note", "cost", "requestId"])
        let setup = try json(OpBody(op: "setup", data: StockSetupBody(menuId: "m1", tracked: true, threshold: 5, cost: nil)))
        XCTAssertEqual(Set((setup["data"] as? [String: Any] ?? [:]).keys), ["menuId", "tracked", "threshold"])
        let bare = try json(OpBody(op: "scan", data: StockScanBody(cafeteriaId: c1, barcode: "6281000000011", quantity: 4, cost: nil, requestId: "r2", product: nil)))
        XCTAssertEqual(Set((bare["data"] as? [String: Any] ?? [:]).keys), ["cafeteriaId", "barcode", "quantity", "requestId"])
        let created = try json(OpBody(op: "scan", data: StockScanBody(cafeteriaId: c1, barcode: "6281000000028", quantity: 0, cost: nil, requestId: "r3", product: StockScanProduct(name: "كيك", category: "حلويات", price: nil))))
        let product = try XCTUnwrap((created["data"] as? [String: Any])?["product"] as? [String: Any])
        XCTAssertEqual(Set(product.keys), ["name", "category"])
    }

    func testTheHandRecordedKindsAreTheWebsitesSix() {
        XCTAssertEqual(StockKinds.all.map { $0.id }, ["receipt", "return", "waste", "damage", "expired", "stocktake"])
        XCTAssertEqual(StockKinds.all.map { $0.effect }, ["add", "add", "remove", "remove", "remove", "count"])
        let ar = TestLanguage.make(.ar, for: self)
        XCTAssertEqual(StockKinds.movementName("purchase", ar), "بيع")
        XCTAssertEqual(StockKinds.movementName("something_new", ar), "something_new")
        XCTAssertEqual(StockKinds.statusName("low", ar), "منخفض")
    }

    // MARK: Data

    private let adminBootstrap = #"""
    {"cafeterias":[{"id":"c1c1c1c1-0000-4000-8000-000000000001","school_id":"a3f9c19bb2ef","name":"مقصف المدرسة","alias":"مقصف البنين","bank_name":"","iban":"","beneficiary":"","active":1,"school_name":"مدرسة النور"},
                   {"id":"c2c2c2c2-0000-4000-8000-000000000002","school_id":"a3f9c19bb2ef","name":"مقصف البنات","alias":"","bank_name":"","iban":"","beneficiary":"","active":1,"school_name":"مدرسة النور"}],
     "menu":[],
     "users":[
      {"id":"u1","email":"manager@example.com","login_identifier":"","phone":"","full_name":"مدير المقصف","role":"fushati_admin","active":1,"must_change_password":0,"activated_at":"2026-11-01T08:00:00.000Z","created_at":"2026-11-01T08:00:00.000Z"},
      {"id":"u2","email":"agent-u2@fushati.invalid","login_identifier":"phone:+966512345678","phone":"+966512345678","full_name":"خالد","role":"fushati_agent","active":1,"must_change_password":0,"activated_at":"2026-11-02T08:00:00.000Z","created_at":"2026-11-02T08:00:00.000Z"},
      {"id":"u3","email":"agent-u3@fushati.invalid","login_identifier":"iqama:1234567890","phone":"","full_name":"بدر","role":"fushati_agent","active":0,"must_change_password":1,"activated_at":"2026-11-03T08:00:00.000Z","created_at":"2026-11-03T08:00:00.000Z"},
      {"id":"u4","email":"agent-u4@fushati.invalid","login_identifier":"phone:+966500000004","phone":"","full_name":"سعد","role":"fushati_agent","active":1,"must_change_password":0,"activated_at":"2026-11-04T08:00:00.000Z","created_at":"2026-11-04T08:00:00.000Z"},
      {"id":"u5","email":"agent-u5@fushati.invalid","login_identifier":"phone:+966500000005","phone":"+966598765432","full_name":"أحمد","role":"fushati_agent","active":1,"must_change_password":0,"activated_at":"2026-11-05T08:00:00.000Z","created_at":"2026-11-05T08:00:00.000Z"}],
     "assignments":[
      {"user_id":"u1","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","permissions":[]},{"user_id":"u1","cafeteria_id":"c2c2c2c2-0000-4000-8000-000000000002","permissions":[]},
      {"user_id":"u2","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","permissions":["pos","menu_propose"]},
      {"user_id":"u3","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","permissions":["pos"]},
      {"user_id":"u4","cafeteria_id":"c2c2c2c2-0000-4000-8000-000000000002","permissions":["pos"]},
      {"user_id":"u5","cafeteria_id":"c1c1c1c1-0000-4000-8000-000000000001","permissions":["pos"]},{"user_id":"u5","cafeteria_id":"c2c2c2c2-0000-4000-8000-000000000002","permissions":["sales_view"]}],
     "transfers":[],"purchases":[],"schools":[],"role":"fushati_admin","mustChangePassword":false,
     "permissions":{"c1c1c1c1-0000-4000-8000-000000000001":["pos","menu_propose","menu_manage","inventory_view","inventory_manage","sales_view","balances_view","transfers_review","reports","presence_view"],"c2c2c2c2-0000-4000-8000-000000000002":["pos","menu_propose","menu_manage","inventory_view","inventory_manage","sales_view","balances_view","transfers_review","reports","presence_view"]}}
    """#

    private let stockFixtureJSON = #"""
{
 "items": [
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m1",
   "name": "عصير",
   "tracked": true,
   "onHand": 0,
   "threshold": 5,
   "costMinor": 200,
   "sold30d": 60,
   "status": "out"
  },
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m2",
   "name": "ماء",
   "tracked": true,
   "onHand": 4,
   "threshold": 5,
   "costMinor": 100,
   "sold30d": 30,
   "status": "low"
  },
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m3",
   "name": "ساندويتش",
   "tracked": true,
   "onHand": 40,
   "threshold": 10,
   "costMinor": null,
   "sold30d": 0,
   "status": "ok"
  },
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m4",
   "name": "تمر",
   "tracked": true,
   "onHand": 12,
   "threshold": 5,
   "costMinor": 150,
   "sold30d": 9,
   "status": "ok"
  },
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m5",
   "name": "حلوى",
   "tracked": false,
   "onHand": 0,
   "threshold": 5,
   "costMinor": null,
   "sold30d": 0,
   "status": "untracked"
  },
  {
   "category": "مشروبات",
   "priceMinor": 350,
   "active": true,
   "available": true,
   "updatedAt": "2026-12-10T08:00:00.000Z",
   "id": "m6",
   "name": "بسكويت",
   "tracked": true,
   "onHand": 3,
   "threshold": 5,
   "costMinor": null,
   "sold30d": 15,
   "status": "low"
  }
 ],
 "sorted": [
  "m1",
  "m6",
  "m2",
  "m4",
  "m3",
  "m5"
 ],
 "summary": {
  "tracked": 5,
  "low": 2,
  "out": 1,
  "untracked": 1,
  "valueMinor": 2200,
  "withoutCost": 2
 },
 "covers": [
  [
   "m1",
   0
  ],
  [
   "m2",
   4
  ],
  [
   "m3",
   null
  ],
  [
   "m4",
   40
  ],
  [
   "m5",
   null
  ],
  [
   "m6",
   6
  ]
 ],
 "moves": [
  "0|receipt|-1|-|quantity",
  "0|receipt|0|-|quantity",
  "0|receipt|1|1|-",
  "0|receipt|3|3|-",
  "0|receipt|5|5|-",
  "0|receipt|6|6|-",
  "0|receipt|100000|100000|-",
  "0|receipt|100001|100001|quantity",
  "0|return|-1|-|quantity",
  "0|return|0|-|quantity",
  "0|return|1|1|-",
  "0|return|3|3|-",
  "0|return|5|5|-",
  "0|return|6|6|-",
  "0|return|100000|100000|-",
  "0|return|100001|100001|quantity",
  "0|waste|-1|-|quantity",
  "0|waste|0|-|quantity",
  "0|waste|1|-|insufficient",
  "0|waste|3|-|insufficient",
  "0|waste|5|-|insufficient",
  "0|waste|6|-|insufficient",
  "0|waste|100000|-|insufficient",
  "0|waste|100001|-|quantity",
  "0|damage|-1|-|quantity",
  "0|damage|0|-|quantity",
  "0|damage|1|-|insufficient",
  "0|damage|3|-|insufficient",
  "0|damage|5|-|insufficient",
  "0|damage|6|-|insufficient",
  "0|damage|100000|-|insufficient",
  "0|damage|100001|-|quantity",
  "0|expired|-1|-|quantity",
  "0|expired|0|-|quantity",
  "0|expired|1|-|insufficient",
  "0|expired|3|-|insufficient",
  "0|expired|5|-|insufficient",
  "0|expired|6|-|insufficient",
  "0|expired|100000|-|insufficient",
  "0|expired|100001|-|quantity",
  "0|stocktake|-1|-|quantity",
  "0|stocktake|0|0|-",
  "0|stocktake|1|1|-",
  "0|stocktake|3|3|-",
  "0|stocktake|5|5|-",
  "0|stocktake|6|6|-",
  "0|stocktake|100000|100000|-",
  "0|stocktake|100001|100001|quantity",
  "0|opening|-1|-|quantity",
  "0|opening|0|-|quantity",
  "0|opening|1|-|-",
  "0|opening|3|-|-",
  "0|opening|5|-|-",
  "0|opening|6|-|-",
  "0|opening|100000|-|-",
  "0|opening|100001|-|quantity",
  "5|receipt|-1|-|quantity",
  "5|receipt|0|-|quantity",
  "5|receipt|1|6|-",
  "5|receipt|3|8|-",
  "5|receipt|5|10|-",
  "5|receipt|6|11|-",
  "5|receipt|100000|100005|-",
  "5|receipt|100001|100006|quantity",
  "5|return|-1|-|quantity",
  "5|return|0|-|quantity",
  "5|return|1|6|-",
  "5|return|3|8|-",
  "5|return|5|10|-",
  "5|return|6|11|-",
  "5|return|100000|100005|-",
  "5|return|100001|100006|quantity",
  "5|waste|-1|-|quantity",
  "5|waste|0|-|quantity",
  "5|waste|1|4|-",
  "5|waste|3|2|-",
  "5|waste|5|0|-",
  "5|waste|6|-|insufficient",
  "5|waste|100000|-|insufficient",
  "5|waste|100001|-|quantity",
  "5|damage|-1|-|quantity",
  "5|damage|0|-|quantity",
  "5|damage|1|4|-",
  "5|damage|3|2|-",
  "5|damage|5|0|-",
  "5|damage|6|-|insufficient",
  "5|damage|100000|-|insufficient",
  "5|damage|100001|-|quantity",
  "5|expired|-1|-|quantity",
  "5|expired|0|-|quantity",
  "5|expired|1|4|-",
  "5|expired|3|2|-",
  "5|expired|5|0|-",
  "5|expired|6|-|insufficient",
  "5|expired|100000|-|insufficient",
  "5|expired|100001|-|quantity",
  "5|stocktake|-1|-|quantity",
  "5|stocktake|0|0|-",
  "5|stocktake|1|1|-",
  "5|stocktake|3|3|-",
  "5|stocktake|5|5|-",
  "5|stocktake|6|6|-",
  "5|stocktake|100000|100000|-",
  "5|stocktake|100001|100001|quantity",
  "5|opening|-1|-|quantity",
  "5|opening|0|-|quantity",
  "5|opening|1|-|-",
  "5|opening|3|-|-",
  "5|opening|5|-|-",
  "5|opening|6|-|-",
  "5|opening|100000|-|-",
  "5|opening|100001|-|quantity"
 ],
 "costs": [
  [
   "12.5",
   "12.5"
  ],
  [
   "١٢٫٥",
   "12.5"
  ],
  [
   "12,5",
   "12.5"
  ],
  [
   "  7 ",
   "7"
  ],
  [
   "",
   ""
  ],
  [
   "abc",
   null
  ],
  [
   "123456",
   null
  ],
  [
   "1.234",
   null
  ],
  [
   ".5",
   null
  ],
  [
   "5.",
   null
  ],
  [
   "0",
   "0"
  ]
 ]
}
"""#
}
