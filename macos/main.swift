import Cocoa
import WebKit

@MainActor
final class Lab: NSObject, NSApplicationDelegate, NSWindowDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    var window: NSWindow!
    private var bridge: BankBridge?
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
        }
        if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
        config.mediaTypesRequiringUserActionForPlayback = .video
        do {
            let bankBridge=try BankBridge(resources:Bundle.main.resourceURL!,smoke: smoke || fullExamSmoke)
            bridge=bankBridge
            config.userContentController.addScriptMessageHandler(bankBridge,contentWorld:.page,name:"bank")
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
    func webView(_ web: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy)->Void) {
        guard let url = action.request.url else { decisionHandler(.cancel);return }
        if action.shouldPerformDownload && url.scheme == "blob" {decisionHandler(.download);return}
        if url.isFileURL && url.standardizedFileURL.path == root.appendingPathComponent("index.html").standardizedFileURL.path {decisionHandler(.allow);return}
        if (action.navigationType == .linkActivated || action.targetFrame == nil) && url.scheme == "https" {NSWorkspace.shared.open(url)}
        decisionHandler(.cancel)
    }
    func webView(_ web: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {download.delegate=self}
    func download(_ download: WKDownload, decideDestinationUsing response:URLResponse, suggestedFilename:String, completionHandler:@escaping (URL?)->Void){
        let panel=NSSavePanel()
        panel.nameFieldStringValue=suggestedFilename
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.url : nil)}
    }
    func webView(_ web: WKWebView, runOpenPanelWith params:WKOpenPanelParameters, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ([URL]?)->Void){
        let panel=NSOpenPanel()
        panel.allowsMultipleSelection=params.allowsMultipleSelection
        panel.beginSheetModal(for:window){result in completionHandler(result == .OK ? panel.urls : nil)}
    }
    func webView(_ web:WKWebView, runJavaScriptConfirmPanelWithMessage message:String, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping (Bool)->Void) {
        guard !(smoke || fullExamSmoke) else { completionHandler(true);return }
        let alert=NSAlert()
        alert.messageText=message
        alert.addButton(withTitle:"确定")
        alert.addButton(withTitle:"取消")
        alert.beginSheetModal(for:window){completionHandler($0 == .alertFirstButtonReturn)}
    }
    func webView(_ web:WKWebView, runJavaScriptAlertPanelWithMessage message:String, initiatedByFrame frame:WKFrameInfo, completionHandler:@escaping ()->Void) {
        guard !(smoke || fullExamSmoke) else { completionHandler();return }
        let alert=NSAlert()
        alert.messageText=message
        alert.beginSheetModal(for:window){_ in completionHandler()}
    }
}
MainActor.assumeIsolated {
    let delegate = Lab()
    let app = NSApplication.shared
    app.setActivationPolicy((delegate.smoke || delegate.fullExamSmoke) ? .accessory : .regular)
    app.delegate=delegate
    withExtendedLifetime(delegate) {app.run()}
}
