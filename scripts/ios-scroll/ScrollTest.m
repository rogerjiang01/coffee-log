// iOS 捲動測試的 App 本體（2026-12-02；以 12-01 修捲動錯誤時臨時寫的那一支為基礎，那一支沒有留下來，從當時的紀錄重建）。
//
// Mac Catalyst 的 WKWebView：UIKit 版的 WKWebView 與 UIScrollView，捲動、回彈、慣性都是 iOS 的那一套（不是 macOS 的捲動）。
// 觸控是合成的：私有 API 造一個 UITouch 與 IOHIDEvent，交給 UIApplication.sendEvent——和手指在螢幕上拖曳走同一條路，
// 不是 JS 的 scrollTo。
//
// 只用 Command Line Tools 建置（build.sh），不需要 Xcode。由 run.mjs 啟動：設定寫在 App 裡的 Resources/config.json，
// 結果寫到 config.out 指定的資料夾（每個情境一份 CSV 與 JSON，最後一個 done），寫完自己結束。
//
// 每個情境：開頁面 → 等畫面好 → 捲到起點 → 從指定的點拖曳（距離、時間、放開前停多久）→ 放開後逐格記下 contentOffset.y，
// 直到停住（或有指定的擾動時，等擾動之後也停住）。count > 1 時連續拖幾次。

#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#include <mach/mach_time.h>

// ── 私有 API：合成觸控（12-01 的做法）─────────────────────────────
typedef struct __IOHIDEvent *IOHIDEventRef;
extern IOHIDEventRef IOHIDEventCreateDigitizerEvent(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat, Boolean, Boolean, uint32_t);
extern IOHIDEventRef IOHIDEventCreateDigitizerFingerEvent(CFAllocatorRef, uint64_t, uint32_t, uint32_t, uint32_t, CGFloat, CGFloat, CGFloat, CGFloat, CGFloat, Boolean, Boolean, uint32_t);
extern void IOHIDEventAppendEvent(IOHIDEventRef, IOHIDEventRef, uint32_t);
extern void IOHIDEventSetIntegerValue(IOHIDEventRef, uint32_t, long);
@interface UIApplication (P) - (UIEvent *)_touchesEvent; @end
@interface UIEvent (P) - (void)_addTouch:(UITouch *)t forDelayedDelivery:(BOOL)d; - (void)_clearTouches; - (void)_setHIDEvent:(IOHIDEventRef)e; @end
@interface UITouch (P) - (void)setPhase:(UITouchPhase)p; - (void)setTimestamp:(NSTimeInterval)t; - (void)setWindow:(UIWindow *)w; - (void)setView:(UIView *)v; - (void)setTapCount:(NSUInteger)n; - (void)_setLocationInWindow:(CGPoint)p resetPrevious:(BOOL)r; - (void)_setIsFirstTouchForView:(BOOL)b; - (void)_setHidEvent:(IOHIDEventRef)e; @end

static UIWindow *win; static WKWebView *web; static NSDictionary *cfg; static NSString *navError = nil;
static NSMutableArray<NSString *> *samples; static double t0 = 0; static NSString *phase = @"準備";

static double now(void) { return CACurrentMediaTime() * 1000.0; }
static void sample(void) {
  // 逐格：contentOffset 是捲動動畫每一格更新的值，這裡比一格（8–16ms）更密地讀，只在值變了或過了 8ms 時記一筆
  static double last = -1; static double lastY = NAN;
  double t = now(); double y = web.scrollView.contentOffset.y;
  if (y != lastY || t - last >= 8) { [samples addObject:[NSString stringWithFormat:@"%.1f,%@,%.2f", t - t0, phase, y]]; last = t; lastY = y; }
}
/** 讓 run loop 跑 sec 秒，同時取樣（捲動的動畫在這段時間裡進行） */
static void spin(double sec) {
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:sec];
  while ([end timeIntervalSinceNow] > 0) { [[NSRunLoop mainRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.003]]; if (samples) sample(); }
}
static id js(NSString *s) {
  __block id r = nil; __block BOOL d = NO;
  [web callAsyncJavaScript:s arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:^(id v, NSError *e) { r = v ?: (e ? @{ @"error": e.localizedDescription } : [NSNull null]); d = YES; }];
  NSDate *end = [NSDate dateWithTimeIntervalSinceNow:10]; while (!d && [end timeIntervalSinceNow] > 0) spin(0.005);
  return r;
}
/** App 自己的紀錄（載入、錯誤），寫在輸出資料夾的 app.log */
static void logLine(NSString *line) {
  NSString *path = [cfg[@"out"] stringByAppendingPathComponent:@"app.log"];
  NSFileHandle *h = [NSFileHandle fileHandleForWritingAtPath:path];
  if (!h) { [@"" writeToFile:path atomically:YES encoding:NSUTF8StringEncoding error:nil]; h = [NSFileHandle fileHandleForWritingAtPath:path]; }
  [h seekToEndOfFile]; [h writeData:[[line stringByAppendingString:@"\n"] dataUsingEncoding:NSUTF8StringEncoding]]; [h closeFile];
}
static void jsAsync(NSString *s) { [web callAsyncJavaScript:s arguments:@{} inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil]; }
static void writeFile(NSString *name, NSString *text) {
  [text writeToFile:[cfg[@"out"] stringByAppendingPathComponent:name] atomically:YES encoding:NSUTF8StringEncoding error:nil];
}

static void touch(UITouch *t, UITouchPhase ph, CGPoint p, BOOL first) {
  [t setPhase:ph]; [t setTimestamp:NSProcessInfo.processInfo.systemUptime];
  [t _setLocationInWindow:p resetPrevious:first];
  BOOL down = ph != UITouchPhaseEnded;
  IOHIDEventRef h = IOHIDEventCreateDigitizerEvent(kCFAllocatorDefault, mach_absolute_time(), 3, 0, 0, ph == UITouchPhaseMoved ? 4 : 3, 0, 0, 0, 0, 0, 0, 0, down, 0);
  IOHIDEventSetIntegerValue(h, (11 << 16) | 25, 1);
  IOHIDEventRef f = IOHIDEventCreateDigitizerFingerEvent(kCFAllocatorDefault, mach_absolute_time(), 1, 2, ph == UITouchPhaseMoved ? 4 : 3, p.x, p.y, 0, 0, 0, down, down, 0);
  IOHIDEventSetIntegerValue(f, (11 << 16) | 25, 1);
  IOHIDEventAppendEvent(h, f, 0);
  [t _setHidEvent:h];
  UIEvent *e = [UIApplication.sharedApplication _touchesEvent];
  [e _clearTouches]; [e _setHIDEvent:h]; [e _addTouch:t forDelayedDelivery:NO];
  [UIApplication.sharedApplication sendEvent:e];
}

/**
 * 一次單指拖曳。(x, y) 是起點（頁面的 CSS px，等於 WKWebView 的 point）；distance 是手指往上的距離（負的是往下）；
 * duration 是拖過去花的毫秒數（速度 ＝ distance ÷ duration）；hold 是放開前停住的毫秒數（0 ＝ 直接放開，帶慣性）
 */
static void drag(CGFloat x, CGFloat y, CGFloat distance, double duration, double hold) {
  CGPoint o = [web convertPoint:CGPointMake(x, y) toView:nil];
  UITouch *t = [[UITouch alloc] init];
  [t setWindow:win]; [t setTapCount:1]; [t setView:[win hitTest:o withEvent:nil]];
  if ([t respondsToSelector:@selector(_setIsFirstTouchForView:)]) [t _setIsFirstTouchForView:YES];
  phase = @"按下"; touch(t, UITouchPhaseBegan, o, YES); spin(0.03);
  phase = @"拖曳";
  int n = MAX(2, (int)round(duration / 8.0));  // 每 8ms 一個移動事件（120Hz 的觸控）
  for (int i = 1; i <= n; i++) { touch(t, UITouchPhaseMoved, CGPointMake(o.x, o.y - distance * i / n), NO); spin(duration / n / 1000.0); }
  if (hold > 0) {
    phase = @"停住";
    // 停住時手指還在螢幕上，有極小的抖動（真的手指不會完全不動；完全不動的話 UIKit 可能把速度當成上一段的）
    for (double h = 0; h < hold; h += 16) { touch(t, UITouchPhaseMoved, CGPointMake(o.x, o.y - distance + (((int)(h / 16)) % 2) * 0.3), NO); spin(0.016); }
  }
  touch(t, UITouchPhaseEnded, CGPointMake(o.x, o.y - distance), NO);
  phase = @"放開";
}

/** 放開後等到停住：minWait 毫秒之內不算；之後連續 settle 毫秒沒有變（±0.5）就停；最多 timeout 毫秒 */
static void waitSettle(double minWait, double settle, double timeout) {
  double start = now(); double lastY = web.scrollView.contentOffset.y; double lastChange = now();
  while (now() - start < timeout) {
    spin(0.01);
    double y = web.scrollView.contentOffset.y;
    if (fabs(y - lastY) > 0.5) { lastY = y; lastChange = now(); }
    if (now() - start >= minWait && now() - lastChange >= settle) return;
  }
}

/** JS 的字串常值：包成一個元素的陣列再取 [0]（NSJSONSerialization 不收單一字串） */
static NSString *json(id o) { return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:o options:NSJSONWritingSortedKeys error:nil] encoding:NSUTF8StringEncoding]; }
static NSString *str(NSString *s) { return [json(@[s]) stringByAppendingString:@"[0]"]; }

/** 等畫面好：載入完成、字型與圖片都到了、selector 出現 */
static BOOL waitReady(NSString *selector, double timeout) {
  NSString *check = [NSString stringWithFormat:@"return document.readyState === 'complete' && document.fonts.status === 'loaded' && [...document.images].every(i => i.complete) && !!document.querySelector(%@)", str(selector)];
  double start = now();
  while (now() - start < timeout) { if ([js(check) isEqual:@YES]) return YES; spin(0.2); }
  return NO;
}

static void runScenario(NSDictionary *s) {
  NSString *origin = cfg[@"origin"];
  NSMutableDictionary *meta = [NSMutableDictionary dictionaryWithDictionary:@{ @"id": s[@"id"] }];
  // 視窗高：情境可以指定比 App 視窗矮（例如 664 ＝ Safari 上下工具列都在時的可視高度），寬度不變
  web.frame = CGRectMake(0, 0, [cfg[@"width"] doubleValue], [s[@"height"] ?: cfg[@"height"] doubleValue]);
  navError = nil;
  [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[origin stringByAppendingString:s[@"url"]]]]];
  spin(1);
  if (s[@"nav"]) { waitReady(@"#__nuxt", 15000); js(s[@"nav"]); spin(1); }
  if (!waitReady(s[@"ready"] ?: @"main", 20000)) {
    id state = js(@"return { url: location.href, readyState: document.readyState, fonts: document.fonts.status, images: [...document.images].filter(i => !i.complete).map(i => i.src).join(' '), text: document.body.innerText.slice(0, 120) }");
    meta[@"error"] = [NSString stringWithFormat:@"等不到 %@：%@%@", s[@"ready"], json(state ?: @{}), navError ? [@"；載入失敗：" stringByAppendingString:navError] : @""]; writeFile([s[@"id"] stringByAppendingString:@".json"], json(meta)); return;
  }
  spin([s[@"wait"] ?: @1500 doubleValue] / 1000.0);  // 資料、照片、淡入都到位
  if (s[@"css"]) { js([NSString stringWithFormat:@"const e = document.createElement('style'); e.textContent = %@; document.head.append(e); return 1", str(s[@"css"])]); spin(0.3); }
  js([NSString stringWithFormat:@"scrollTo(0, %@); return 1", s[@"startScroll"] ?: @0]); spin(0.6);

  // 起點：selector 的中心（夾在視窗裡），或直接給 y
  NSDictionary *from = s[@"from"] ?: @{};
  CGFloat H = web.bounds.size.height, W = web.bounds.size.width;
  CGFloat x = W / 2, y = [from[@"y"] ?: @(H * 0.6) doubleValue];
  if (from[@"selector"]) {
    id r = js([NSString stringWithFormat:@"const e = document.querySelector(%@); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, top: b.top, bottom: b.bottom }", str(from[@"selector"])]);
    if (![r isKindOfClass:NSDictionary.class]) { meta[@"error"] = [NSString stringWithFormat:@"找不到起點 %@", from[@"selector"]]; writeFile([s[@"id"] stringByAppendingString:@".json"], json(meta)); return; }
    x = [r[@"x"] doubleValue]; y = MIN(MAX([r[@"y"] doubleValue], 20), H - 20);
  }
  id page = js(@"return { scrollHeight: document.scrollingElement.scrollHeight, innerHeight, innerWidth, scrollY, maxTouchPoints: navigator.maxTouchPoints, ua: navigator.userAgent }");
  meta[@"page"] = page; meta[@"start"] = @{ @"x": @(round(x)), @"y": @(round(y)) };
  meta[@"maxScroll"] = @(web.scrollView.contentSize.height - web.scrollView.bounds.size.height + web.scrollView.adjustedContentInset.top + web.scrollView.adjustedContentInset.bottom);

  CGFloat distance = [s[@"distance"] ?: @400 doubleValue]; double duration = [s[@"duration"] ?: @250 doubleValue], hold = [s[@"hold"] ?: @0 doubleValue];
  int count = [s[@"count"] ?: @1 intValue];
  NSDictionary *perturb = s[@"perturb"];
  // inner：浮層裡的捲動容器（2026-12-20，選擇頁）。拖之前與停住之後各讀一次它的 scrollTop：頁面捲不動時，要分得出是「整個捲不動」還是「只捲浮層裡面」
  NSString *innerJs = s[@"inner"] ? [NSString stringWithFormat:@"const e = document.querySelector(%@); return e ? e.scrollTop : null", str(s[@"inner"])] : nil;
  if (innerJs) meta[@"innerBefore"] = js(innerJs) ?: [NSNull null];
  samples = [NSMutableArray arrayWithObject:@"t_ms,phase,scroll_y"]; t0 = now(); phase = @"準備"; spin(0.1);
  NSMutableArray *releases = [NSMutableArray array];
  for (int i = 0; i < count; i++) {
    drag(x, y, distance, duration, hold);
    [releases addObject:@(round((now() - t0) * 10) / 10)];
    if (perturb && i == count - 1) {
      // 擾動：放開後 at 毫秒在頁面裡跑一段 JS（例如標題區變高再還原，模擬可捲距離改變），不等它
      double at = [perturb[@"at"] doubleValue];
      waitSettle(at, 0, at + 1); phase = @"擾動"; jsAsync(perturb[@"js"]);
      meta[@"perturbAt"] = @(round((now() - t0) * 10) / 10);
      waitSettle([perturb[@"wait"] ?: @1000 doubleValue], [s[@"settle"] ?: @800 doubleValue], [s[@"timeout"] ?: @8000 doubleValue]);
    } else {
      waitSettle(200, [s[@"settle"] ?: @800 doubleValue], [s[@"timeout"] ?: @8000 doubleValue]);
    }
    phase = @"停住後";
    if (i < count - 1) { phase = @"準備"; spin(0.2); }
  }
  meta[@"releases"] = releases;
  meta[@"finalScrollY"] = js(@"return scrollY");
  if (innerJs) meta[@"innerAfter"] = js(innerJs) ?: [NSNull null];
  NSArray *lines = samples; samples = nil;
  writeFile([s[@"id"] stringByAppendingString:@".csv"], [[lines componentsJoinedByString:@"\n"] stringByAppendingString:@"\n"]);
  writeFile([s[@"id"] stringByAppendingString:@".json"], json(meta));
}

static void run(void) {
  NSDictionary *c = cfg[@"cookie"];
  __block BOOL set = NO;
  [web.configuration.websiteDataStore.httpCookieStore setCookie:[NSHTTPCookie cookieWithProperties:@{ NSHTTPCookieName: c[@"name"], NSHTTPCookieValue: c[@"value"], NSHTTPCookieDomain: c[@"domain"], NSHTTPCookiePath: c[@"path"] }] completionHandler:^{ set = YES; }];
  while (!set) spin(0.05);
  for (NSDictionary *s in cfg[@"scenarios"]) runScenario(s);
  writeFile(@"done", @"done\n");
  exit(0);
}

@interface VC : UIViewController <WKNavigationDelegate> @end
@implementation VC
- (void)webView:(WKWebView *)w didStartProvisionalNavigation:(WKNavigation *)n { logLine([@"載入 " stringByAppendingString:w.URL.absoluteString ?: @"?"]); }
- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)n { logLine([@"載入完成 " stringByAppendingString:w.URL.absoluteString ?: @"?"]); }
- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e { navError = e.localizedDescription; logLine([@"載入失敗 " stringByAppendingString:e.description]); }
- (void)webView:(WKWebView *)w didFailNavigation:(WKNavigation *)n withError:(NSError *)e { navError = e.localizedDescription; logLine([@"載入失敗 " stringByAppendingString:e.description]); }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { logLine(@"WebContent 程序結束了"); }
- (void)viewDidAppear:(BOOL)a {
  [super viewDidAppear:a]; if (web) return; win = self.view.window;
  WKWebViewConfiguration *c = [WKWebViewConfiguration new];
  c.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
  c.defaultWebpagePreferences.preferredContentMode = WKContentModeMobile;
  // 固定時鐘：Date 從 config.now 起算（照樣往前走；捲動與動畫用的 performance.now、requestAnimationFrame 不動）
  NSString *clock = [NSString stringWithFormat:@"(() => { const D = Date, off = %@ - D.now(); function F(...a) { if (!new.target) return D(); return a.length ? new D(...a) : new D(D.now() + off) } F.prototype = D.prototype; F.now = () => D.now() + off; F.parse = D.parse; F.UTC = D.UTC; window.Date = F })()", cfg[@"now"]];
  [c.userContentController addUserScript:[[WKUserScript alloc] initWithSource:clock injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
  // 往外的請求：只放行本機與 Google Fonts（nuxt.config 載入的 Noto Sans TC；離線時退回系統字型）。其他一律擋掉，例如正式的 Supabase
  __block BOOL compiled = NO;
  // 內容阻擋器的 regex 不支援「|」，每個主機一條
  NSMutableArray *ruleArray = [NSMutableArray arrayWithObject:@{ @"trigger": @{ @"url-filter": @".*" }, @"action": @{ @"type": @"block" } }];
  for (NSString *allow in @[@"^https?://localhost[:/]", @"^https?://127\\.0\\.0\\.1[:/]", @"^https://fonts\\.googleapis\\.com/", @"^https://fonts\\.gstatic\\.com/"])
    [ruleArray addObject:@{ @"trigger": @{ @"url-filter": allow }, @"action": @{ @"type": @"ignore-previous-rules" } }];
  NSString *rules = json(ruleArray);
  [WKContentRuleListStore.defaultStore compileContentRuleListForIdentifier:@"local-only" encodedContentRuleList:rules completionHandler:^(WKContentRuleList *list, NSError *e) {
    if (list) [c.userContentController addContentRuleList:list]; else logLine([NSString stringWithFormat:@"內容阻擋規則編譯失敗：%@", e]);
    compiled = YES;
  }];
  while (!compiled) [[NSRunLoop mainRunLoop] runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.01]];
  web = [[WKWebView alloc] initWithFrame:CGRectMake(0, 0, [cfg[@"width"] doubleValue], [cfg[@"height"] doubleValue]) configuration:c];
  web.navigationDelegate = self;
  web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
  [self.view addSubview:web];
  // 從 NSTimer 開始跑，不要從 dispatch 到 main queue 的 block 裡跑：run() 用巢狀的 run loop 等（spin），
  // 在 main queue 的 block 裡時，main queue 不會再被服務，WebKit 的載入就停住（頁面一直是 about:blank；12-01 那一支也是這樣做的）
  [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:NO block:^(NSTimer *t) { run(); }];
}
@end

@interface AD : UIResponder <UIApplicationDelegate, UIWindowSceneDelegate> @property (nonatomic) UIWindow *window; @end
@implementation AD
- (UISceneConfiguration *)application:(UIApplication *)a configurationForConnectingSceneSession:(UISceneSession *)s options:(UISceneConnectionOptions *)o {
  UISceneConfiguration *c = [[UISceneConfiguration alloc] initWithName:nil sessionRole:s.role]; c.delegateClass = AD.class; return c;
}
- (void)scene:(UIScene *)s willConnectToSession:(UISceneSession *)ss options:(UISceneConnectionOptions *)o {
  UIWindowScene *ws = (UIWindowScene *)s;
  NSData *d = [NSData dataWithContentsOfFile:[NSBundle.mainBundle pathForResource:@"config" ofType:@"json"]];
  cfg = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
  CGSize z = CGSizeMake([cfg[@"width"] doubleValue], [cfg[@"height"] doubleValue]);
  ws.sizeRestrictions.minimumSize = z; ws.sizeRestrictions.maximumSize = z;
  ws.titlebar.titleVisibility = UITitlebarTitleVisibilityHidden;
  self.window = [[UIWindow alloc] initWithWindowScene:ws];
  self.window.rootViewController = [VC new];
  [self.window makeKeyAndVisible];
}
@end

int main(int argc, char **argv) { @autoreleasepool { return UIApplicationMain(argc, argv, nil, @"AD"); } }
