import XCTest

/// 在模擬器上走一遍（2026-12-24）。資料是假 Supabase（scripts/flow/fake-server.mjs），不連正式庫。
///
/// - testMainFlow：登入 → 總覽 → 新增紀錄並儲存 → 開碼錶 → 關掉 App 再打開，仍然是登入的。沒過就是壞了
/// - testAfterReinstall：刪掉 App 再重裝之後，要重新登入。workflow 在其他測試跑完、刪掉 App 之後單獨跑
/// - testObserve…：和原生 App 比起來的差別（鍵盤、返回手勢、浮層、捲動、系統選單）。只記錄現象，不判斷對錯
///
/// 每一步印一行「MARK 時間 名稱」：和錄影的開始時間相減，就是那一步在錄影裡的第幾秒（.github/workflows/ios.yml）。
final class AppUITests: XCTestCase {
    private let app = XCUIApplication()
    private let password = "laeta-flow"
    private let bean = "瓜地馬拉 微微特南果"

    override func setUp() {
        continueAfterFailure = false
        app.launchArguments = ["-AppleLanguages", "(zh-Hant-TW)", "-AppleLocale", "zh_TW"]
    }

    /// 沒過的時候把當下的畫面與元素印出來：雲端的一次執行要很久，不要為了看是什麼狀況再跑一次
    override func record(_ issue: XCTIssue) {
        shot("沒過的時候")
        print("沒過的時候畫面上的元素：\n\(app.debugDescription)")
        super.record(issue)
    }

    // MARK: - 主要流程

    func testMainFlow() {
        settle(3) // 測試開始之後才開始錄影
        XCUIDevice.shared.press(.home) // 前面打開過設定，直接開的話狀態列會多一個「◀ Settings」
        settle()
        mark("打開 App")
        app.launch()
        signIn()

        openNewBrew()
        pickBean()
        let dose = field("粉重")
        type("17.3", into: dose)
        shot("新增紀錄")
        dismissKeyboard()
        let save = app.buttons["儲存"]
        scrollTo(save)
        mark("儲存紀錄")
        save.tap()
        XCTAssertTrue(app.buttons["放大豆袋照片"].waitForExistence(timeout: 15) || text(bean).exists, "儲存後到結算頁")
        settle()
        shot("結算頁")
        app.descendants(matching: .any)["完成"].firstMatch.tap()

        openNewBrew()
        startStopwatch()
        settle(3)
        XCTAssertTrue(app.staticTexts["注水中"].exists, "碼錶在計時")
        shot("碼錶")

        mark("關掉 App")
        app.terminate()
        app.launch()
        mark("重新打開 App")
        XCTAssertTrue(newBrewButton.waitForExistence(timeout: 20), "重新打開後仍然是登入的")
        XCTAssertFalse(app.secureTextFields.firstMatch.exists, "沒有回到登入頁")
        settle(2)
        shot("重新打開後的總覽")
    }

    func testAfterReinstall() {
        app.launch()
        mark("刪掉再重裝後打開 App")
        XCTAssertTrue(app.secureTextFields.firstMatch.waitForExistence(timeout: 60), "重裝之後要重新登入")
        settle(2)
        shot("重裝後的登入頁")
        signIn()
        app.terminate()
        app.launch()
        XCTAssertTrue(newBrewButton.waitForExistence(timeout: 60), "重裝後登入過，關掉再打開仍然是登入的")
    }

    // MARK: - 和原生 App 的差別：只記錄

    func testObserveKeyboardAndForm() {
        openSignedIn()
        openNewBrew()
        let notes = field("心得筆記")
        scrollTo(notes)
        mark("鍵盤：點最下面的心得筆記")
        notes.tap()
        settle(2)
        note("鍵盤打開時，心得筆記的位置 \(Int(notes.frame.midY))，鍵盤上緣 \(Int(app.keyboards.firstMatch.frame.minY))")
        shot("鍵盤_心得筆記")
        mark("鍵盤：打開時往下捲")
        app.swipeDown()
        settle()
        note("鍵盤打開時往下捲，鍵盤還在：\(app.keyboards.firstMatch.exists)")
        shot("鍵盤_捲動之後")
        dismissKeyboard()
        app.swipeDown(velocity: .fast)
        app.swipeDown(velocity: .fast)
        settle()
        mark("日期：點沖煮日期")
        let date = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS '沖煮日期'")).firstMatch
        if date.exists {
            // 右邊的日期膠囊：由那一列的高度、螢幕寬度的 56% 算出來
            app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.width * 0.56, dy: date.frame.midY)).tap()
        }
        settle(2)
        shot("日期選擇")
    }

    func testObserveNavigation() {
        openSignedIn()
        tab("紀錄")
        settle(2)
        mark("捲動：紀錄列表快速往上滑")
        app.swipeUp(velocity: .fast)
        settle()
        shot("捲動_紀錄列表")
        mark("捲動：點狀態列回到最上面")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.012)).tap()
        settle(2)
        shot("捲動_點狀態列之後")
        mark("捲動：在最上面往下拉")
        drag(from: CGVector(dx: 0.5, dy: 0.3), to: CGVector(dx: 0.5, dy: 0.7))
        settle()

        mark("長按：紀錄卡片")
        let card = app.links.matching(NSPredicate(format: "label CONTAINS %@", bean)).firstMatch
        card.press(forDuration: 1.2)
        settle(2)
        shot("長按_紀錄卡片")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)).tap()
        settle(2)

        if card.isHittable { card.tap() }
        settle(5)
        let share = app.buttons["分享"]
        note("進到紀錄詳情：\(share.waitForExistence(timeout: 5))")
        shot("紀錄詳情")
        mark("返回手勢：從左緣往右滑")
        drag(from: CGVector(dx: 0.005, dy: 0.5), to: CGVector(dx: 0.85, dy: 0.5))
        settle(2)
        note("從左緣往右滑之後，還停在紀錄詳情：\(share.exists)")
        shot("返回手勢_之後")
        settle(5)
        shot("返回手勢_再過5秒")

        guard share.exists else { return }
        share.tap()
        settle()
        shot("分享_對話框")
        mark("分享：打開系統的分享選單")
        app.buttons.matching(identifier: "分享").allElementsBoundByIndex.last?.tap()
        settle(15)
        shot("分享_系統選單")
    }

    func testObserveSheetsAndPhoto() {
        openSignedIn()
        openNewBrew()
        mark("浮層：打開選擇豆子")
        beanRow.tap()
        settle(2)
        shot("浮層_選擇豆子")
        mark("浮層：往下拖想關掉")
        drag(from: CGVector(dx: 0.5, dy: 0.12), to: CGVector(dx: 0.5, dy: 0.85))
        settle(2)
        note("往下拖之後，選擇豆子還開著：\(app.buttons["關閉"].exists)")
        app.buttons["關閉"].firstMatch.tap()
        settle()

        mark("碼錶：開始後回主畫面 6 秒")
        startStopwatch()
        settle(2)
        XCUIDevice.shared.press(.home)
        settle(6)
        app.activate()
        settle(1)
        mark("碼錶：回到 App")
        shot("碼錶_從背景回來")
        app.buttons["收起"].firstMatch.tap()
        settle()
        app.links["離開"].firstMatch.tap()
        settle()

        tab("豆子")
        settle()
        app.links["新增豆子"].firstMatch.tap()
        settle(2)
        mark("照片：點上傳照片")
        let photo = app.buttons.matching(NSPredicate(format: "label CONTAINS '照片'")).firstMatch
        if photo.exists { photo.tap() }
        settle(2)
        shot("照片_系統選單")
    }

    // MARK: - 共用

    private var newBrewButton: XCUIElement { app.links["新增紀錄"].firstMatch }

    private func openSignedIn() {
        app.launch()
        if !newBrewButton.waitForExistence(timeout: 8) { signIn() }
        settle(2)
    }

    private func signIn() {
        let email = app.textFields.firstMatch
        XCTAssertTrue(email.waitForExistence(timeout: 30), "沒登入：到登入頁")
        settle(2)
        shot("登入")
        type("fake@example.test", into: email)
        let secret = app.secureTextFields.firstMatch
        type(password, into: secret)
        shot("登入_鍵盤")
        mark("按登入")
        secret.typeText("\n")
        // 系統可能問要不要儲存密碼
        let notNow = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons.matching(NSPredicate(format: "label IN {'稍後再說', '以後再說', 'Not Now'}")).firstMatch
        if notNow.waitForExistence(timeout: 4) { notNow.tap() }
        let inApp = app.buttons.matching(NSPredicate(format: "label IN {'稍後再說', '以後再說', 'Not Now'}")).firstMatch
        if inApp.exists { inApp.tap() }
        XCTAssertTrue(newBrewButton.waitForExistence(timeout: 20), "登入後在總覽")
        settle(2)
        shot("總覽")
    }

    private func openNewBrew() {
        XCTAssertTrue(newBrewButton.waitForExistence(timeout: 15))
        newBrewButton.tap()
        XCTAssertTrue(beanRow.waitForExistence(timeout: 15), "新增紀錄的表單出現")
        settle()
    }

    private func pickBean() {
        beanRow.tap()
        let done = app.buttons["完成"].firstMatch
        XCTAssertTrue(done.waitForExistence(timeout: 10))
        settle()
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", bean)).allElementsBoundByIndex.last { $0.isHittable }?.tap()
        done.tap()
        settle()
    }

    /// 前面的測試開過碼錶的話它還在計時（關掉 App 也不會停），右上角是時間不是「開始沖煮」：打開它就好
    private func startStopwatch() {
        if app.buttons["開始沖煮"].exists {
            app.buttons["開始沖煮"].tap()
            button(containing: "開始注水").tap()
        }
        else {
            button(containing: "總時間").tap()
        }
        XCTAssertTrue(button(containing: "開始停水").waitForExistence(timeout: 10), "倒數 3 秒之後開始計時")
    }

    private func tab(_ name: String) { app.links[name].firstMatch.tap() }

    private func text(_ value: String) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", value)).firstMatch
    }

    private func button(containing value: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", value)).firstMatch
    }

    /// 表單的「豆子」那一列。按鈕由 <label> 命名，念出來是「豆子必填」，不是畫面上的「選擇豆子」
    private var beanRow: XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH '豆子' AND label CONTAINS '必填'")).firstMatch
    }

    private func field(_ label: String) -> XCUIElement {
        let match = NSPredicate(format: "label CONTAINS %@", label)
        let input = app.textFields.matching(match).firstMatch
        return input.waitForExistence(timeout: 3) ? input : app.textViews.matching(match).firstMatch
    }

    private func scrollTo(_ element: XCUIElement) {
        for _ in 0..<8 where !(element.exists && element.isHittable && element.frame.maxY < app.frame.height - 40) { app.swipeUp() }
    }

    /// 點了之後等鍵盤出來才打字；雲端的機器慢，點一下不一定馬上有反應
    private func type(_ text: String, into element: XCUIElement) {
        for _ in 0..<4 {
            element.tap()
            if app.keyboards.firstMatch.waitForExistence(timeout: 10) { break }
        }
        settle()
        element.typeText(text)
    }

    private func dismissKeyboard() {
        guard app.keyboards.firstMatch.exists else { return }
        let done = app.toolbars.buttons.allElementsBoundByIndex.last
        if let done, done.isHittable { done.tap() }
        settle()
    }

    private func drag(from: CGVector, to: CGVector) {
        app.coordinate(withNormalizedOffset: from).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: to))
    }

    private func settle(_ seconds: TimeInterval = 1) { Thread.sleep(forTimeInterval: seconds) }

    private func mark(_ name: String) { print("MARK \(Date().timeIntervalSince1970) \(name)") }

    private func note(_ text: String) { print("NOTE \(text)") }

    private func shot(_ name: String) {
        mark("截圖 \(name)")
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
