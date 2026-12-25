import UIKit
import Capacitor
import Security

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        forgetSignInAfterReinstall()
        return true
    }

    /// 刪掉 App 再重裝，要重新登入（2026-12-24）。
    ///
    /// iOS 刪除 App 時不會刪掉它在 Keychain 裡的東西，重裝後會直接是登入的。UserDefaults 會跟著 App 一起刪掉，
    /// 所以「這次安裝打開過」記在那裡：沒有記號就是剛裝好，先清掉上一次安裝留下的登入狀態。
    /// 要在網頁載入之前做完，網頁一開始就會去讀登入狀態。
    private func forgetSignInAfterReinstall() {
        // 重新開機後還沒解鎖過時，UserDefaults 讀不到，看起來會像剛裝好：這次不判斷，不然會把人登出
        guard UIApplication.shared.isProtectedDataAvailable else { return }
        let key = "openedSinceInstall"
        guard !UserDefaults.standard.bool(forKey: key) else { return }
        let status = SecItemDelete([kSecClass: kSecClassGenericPassword] as CFDictionary)
        // 沒刪成功就不留記號，下次打開再試
        if status == errSecSuccess || status == errSecItemNotFound {
            UserDefaults.standard.set(true, forKey: key)
        }
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}
