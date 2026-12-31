import Cocoa
import WebKit

// BEGIN DICTATION DELAY
// Optional local-only clock bridge for user-driven post-answer feedback; isolated for QA extraction.
final class DictationDelayBridge: NSObject, WKScriptMessageHandlerWithReply {
    private static let maxInFlight = 8
    private var inFlight = 0

    private static func isTrustedMainFrame(_ frame: WKFrameInfo) -> Bool {
        guard frame.isMainFrame, let url = frame.request.url, url.isFileURL else { return false }
        return url.lastPathComponent == "index.html"
    }

    private static func validatedMilliseconds(_ body: Any) -> Int? {
        guard let number = body as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID() else { return nil }
        let value = number.doubleValue
        guard value.isFinite, value.rounded() == value,
              value >= 1, value <= 2000 else { return nil }
        return Int(value)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.name == "dictationDelay" else {
            replyHandler(nil, "无效的延迟请求")
            return
        }
        guard Thread.isMainThread else {
            replyHandler(nil, "须在主线程请求延迟")
            return
        }
        guard Self.isTrustedMainFrame(message.frameInfo) else {
            replyHandler(nil, "仅允许主框本地 index.html")
            return
        }
        guard let ms = Self.validatedMilliseconds(message.body) else {
            replyHandler(nil, "延迟必须为 1...2000 的整数毫秒")
            return
        }
        guard inFlight < Self.maxInFlight else {
            replyHandler(nil, "并发延迟请求过多")
            return
        }
        inFlight += 1
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms)) {
            self.inFlight -= 1
            replyHandler(true, nil)
        }
    }
}
// END DICTATION DELAY

@MainActor
final class Lab: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    var window: NSWindow!
    private var bridge: BankBridge?
    private var dictationDelayBridge: DictationDelayBridge?
    var draftPhase = 0
    let smoke = CommandLine.arguments.contains("--smoke-test")
    // 整卷模考 + 听写限时快捷键的静默验收脚本；--continuous-smoke 为别名。
    let fullExamSmoke = CommandLine.arguments.contains("--full-exam-smoke") || CommandLine.arguments.contains("--continuous-smoke")
    let root = Bundle.main.resourceURL!.appendingPathComponent("web")
    func applicationDidFinishLaunching(_ notification: Notification) {
        // 静默冒烟进程无可见窗口，App Nap 会挂起整个进程使 JS 定时器停摆
        // （实测仅 0.4s CPU/2min，inactiveSchedulingPolicy=.none 不够）；
        // 仅测试进程内生效，不影响系统行为。
        if smoke || fullExamSmoke {
            ProcessInfo.processInfo.beginActivity(options:[.userInitiated], reason:"IELTS continuous smoke test")
        }
        let main = NSMenu()
        let app = NSMenu()
        main.addItem(withTitle: "Lab", action: nil, keyEquivalent: "").submenu = app
        app.addItem(withTitle: "退出 IELTS Review Lab", action: #selector(NSApplication.terminate(_:)), keyEquivalent:"q")
        let edit = NSMenu(title:"编辑")
        main.addItem(withTitle:"编辑", action:nil,keyEquivalent:"").submenu = edit
        for (name,action,key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.addItem(withTitle:name,action:Selector(action),keyEquivalent:key)
        }
        let view = NSMenu(title:"窗口")
        main.addItem(withTitle:"窗口",action:nil,keyEquivalent:"").submenu = view
        view.addItem(withTitle:"全屏",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f").keyEquivalentModifierMask = [.control,.command]
        NSApp.mainMenu = main
        let config = WKWebViewConfiguration()
        if smoke || fullExamSmoke {
            config.websiteDataStore = .nonPersistent()
            // Smoke-only silence guard: page world, document-start, main frame only.
            // Never installed for normal launches, so user audio/volume are untouched.
            config.userContentController.addUserScript(WKUserScript(source:Self.smokeSilenceScript,injectionTime:.atDocumentStart,forMainFrameOnly:true,in:.page))
        }
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
        config.mediaTypesRequiringUserActionForPlayback = .video
        do {
            let bankBridge=try BankBridge(resources:Bundle.main.resourceURL!,smoke: smoke || fullExamSmoke)
            bridge=bankBridge
            config.userContentController.addScriptMessageHandler(bankBridge,contentWorld:.page,name:"bank")
            let delayBridge = DictationDelayBridge()
            dictationDelayBridge = delayBridge
            config.userContentController.addScriptMessageHandler(delayBridge,contentWorld:.page,name:"dictationDelay")
        } catch {
            if !(smoke || fullExamSmoke) || CommandLine.arguments.contains("--lab-live") { NSAlert(error:error).runModal() }
            print("Bank initialization failed:",error);exit(8)
        }
        let web = WKWebView(frame:.zero, configuration:config)
        web.uiDelegate = self
        web.navigationDelegate = self
        window = NSWindow(contentRect:NSMakeRect(0,0,1240,800),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
        window.minSize = NSSize(width:1000,height:620)
        window.title = "IELTS Review Lab"
        window.contentView = web
        window.delegate = self
        window.center()
        bridge?.attach(window:window,webView:web)
        if !(smoke || fullExamSmoke) || CommandLine.arguments.contains("--lab-live") || CommandLine.arguments.contains("--voice-live") || CommandLine.arguments.contains("--learning-live") {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps:true)
        }
        let page = root.appendingPathComponent("index.html")
        web.loadFileURL(page,allowingReadAccessTo:root)
        if smoke || fullExamSmoke { DispatchQueue.main.asyncAfter(deadline:.now()+140){ print("Smoke timeout", web.title ?? "no page"); exit(2) } }
    }
    func windowShouldClose(_ sender: NSWindow) -> Bool {
        if bridge?.hasActiveExamSession == true {
            sender.orderOut(nil)
            return false
        }
        return true
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        if !flag {
            bridge?.showMainWindow()
        }
        return true
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool {
        if bridge?.hasActiveExamSession == true { return false }
        return !sender.windows.contains { $0 is NSPanel && $0.isVisible }
    }
    func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
        guard smoke || fullExamSmoke else {return}
        if CommandLine.arguments.contains("--draft-recovery") {
            let script = draftPhase == 0 ? Self.draftWriteScript : Self.draftVerifyScript
            web.callAsyncJavaScript(script, arguments:[:], in:nil,in:.page) { [weak self] result in
                guard let self else { return }
                switch result {
                case .success(let value):
                    if self.draftPhase == 0 {
                        self.draftPhase = 1
                        web.reload()
                    } else {
                        print("Native smoke:",value);exit(0)
                    }
                case .failure(let error): print("Smoke failed:",error);exit(4)
                }
            }
            return
        }
        web.callAsyncJavaScript(fullExamSmoke ? Self.fullExamSmokeScript : Self.testScript, arguments:[:], in:nil,in:.page) { result in
            switch result {
            case .success(let value): print("Native smoke:",value);exit(0)
            case .failure(let error): print("Smoke failed:",error);exit(4)
            }
        }
    }
    // 离线限制（恢复 b8edf87 早期形态，保留可信本地框保护）：
    // 主框仅允许内置本地 index.html（既有 SPA 路由）；无远程子框、无嵌入房间页，
    // 远程页永不当主框也不得把顶层换成子框。仅可信本地框内用户真实点击的
    // HTTPS 学习链接可走系统浏览器（targetFrame==nil 的脚本 window.open 不外开，
    // HTTP 永不放行）；下载仅限可信本地框触发的 blob 本地导出。
    private func isStrictHTTPS(_ url: URL) -> Bool {
        guard url.scheme == "https" else { return false }
        guard url.user?.isEmpty ?? true, url.password?.isEmpty ?? true else { return false }
        guard url.port == nil || url.port == 443 else { return false }
        return true
    }
    private func isTrustedLocalURL(_ url: URL?) -> Bool {
        guard let url, url.isFileURL else { return false }
        let path = url.standardizedFileURL.path
        return path == root.appendingPathComponent("index.html").standardizedFileURL.path
    }
    private func isTrustedLocalFrame(_ frame: WKFrameInfo?) -> Bool {
        guard let frame else { return false }
        return isTrustedLocalURL(frame.request.url)
    }
    private func isTrustedLocalSource(_ action: WKNavigationAction) -> Bool {
        if #available(macOS 11.0, *) { return isTrustedLocalFrame(action.sourceFrame) }
        return false
    }
    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        guard let url = action.request.url else { decisionHandler(.cancel);return }
        // 下载仅限可信本地框触发的 blob（本地导出）；远程框触发的下载直接取消，不弹保存框。
        if action.shouldPerformDownload {
            decisionHandler(url.scheme == "blob" && isTrustedLocalSource(action) ? .download : .cancel);return
        }
        let isMainFrame = action.targetFrame?.isMainFrame ?? true
        if url.isFileURL {
            let path = url.standardizedFileURL.path
            let mainIndex = root.appendingPathComponent("index.html").standardizedFileURL.path
            if path == mainIndex && isMainFrame {decisionHandler(.allow);return}
            decisionHandler(.cancel);return
        }
        // 仅可信本地框（主框 index）内真实点击的 HTTPS 才走系统浏览器；
        // targetFrame==nil 的脚本 window.open（多为 navigationType=.other）
        // 不再系统打开。HTTP 永不放行。
        if action.navigationType == .linkActivated && isTrustedLocalSource(action) && isStrictHTTPS(url) {
            NSWorkspace.shared.open(url)
        }
        decisionHandler(.cancel)
    }
    func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {download.delegate=self}
    func download(_ download: WKDownload, decideDestinationUsing response:URLResponse, suggestedFilename:String, completionHandler:@escaping (URL?)->Void){
        let panel=NSSavePanel()
        panel.nameFieldStringValue=suggestedFilename
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.url : nil)}
    }
    func webView(_ web: WKWebView, runOpenPanelWith params:WKOpenPanelParameters, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ([URL]?)->Void){
        guard isTrustedLocalFrame(frame) else { completionHandler(nil);return }
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=params.allowsMultipleSelection
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls : nil)}
    }
    func webView(_ web:WKWebView, runJavaScriptConfirmPanelWithMessage message:String, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping (Bool)->Void) {
        guard !(smoke || fullExamSmoke) else { completionHandler(true);return }
        guard isTrustedLocalFrame(frame) else { completionHandler(false);return }
        let alert=NSAlert()
        alert.messageText=message
        alert.addButton(withTitle:"确定")
        alert.addButton(withTitle:"取消")
        alert.beginSheetModal(for:window){completionHandler($0 == .alertFirstButtonReturn)}
    }
    func webView(_ web:WKWebView, runJavaScriptAlertPanelWithMessage message:String, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ()->Void) {
        guard !(smoke || fullExamSmoke) else { completionHandler();return }
        guard isTrustedLocalFrame(frame) else { completionHandler();return }
        let alert=NSAlert()
        alert.messageText=message
        alert.beginSheetModal(for:window){_ in completionHandler()}
    }
    func webView(_ web: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        completionHandler(nil)
    }
}
MainActor.assumeIsolated {
    let delegate = Lab()
    let app = NSApplication.shared
    app.setActivationPolicy((delegate.smoke || delegate.fullExamSmoke) ? .accessory : .regular)
    app.delegate=delegate
    withExtendedLifetime(delegate) {app.run()}
}
