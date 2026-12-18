import Cocoa
import WebKit

@MainActor
final class TimerBar: NSObject {
    private let item=NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
    private weak var web:WKWebView?
    private var ticker:Timer?
    private var deadline:TimeInterval?
    private var seconds=0
    private var finished=false
    private var current=0
    private var count=0
    private var prefix="R"
    private var here=false
    override init(){
        super.init()
        item.button?.image=NSImage(systemSymbolName:"timer",accessibilityDescription:"雅思伴随计时")
        item.button?.imagePosition = .imageLeading
        item.button?.font = .monospacedDigitSystemFont(ofSize:13,weight:.medium)
    }
    func update(_ input:[String:Any],_ view:WKWebView?){
        web=view
        here=input["here"] as? Bool == true
        if here {
            switch input["mode"] as? String {
            case "writing":prefix="T"
            case "listening":prefix="L"
            default:prefix="R"
            }
            current=input["index"] as? Int ?? 0
            count=min(4,max(0,input["count"] as? Int ?? 0))
            finished=input["finished"] as? Bool == true
            seconds=min(10800,max(0,input["seconds"] as? Int ?? 0))
            deadline=(input["deadline"] as? Double).map{$0/1000}
        }
        ticker?.invalidate()
        if deadline != nil {
            let timer=Timer(timeInterval:0.5,repeats:true){[weak self] _ in
                MainActor.assumeIsolated { self?.refresh() }
            }
            RunLoop.main.add(timer,forMode:.common)
            ticker=timer
        }
        refresh()
        menu()
    }
    private func refresh(){
        if let end=deadline {
            seconds=Int(min(10800,max(0,ceil(end-Date().timeIntervalSince1970))))
            if seconds==0 { ticker?.invalidate();deadline=nil;menu() }
        }
        let time=String(format:"%02d:%02d",seconds/60,seconds%60)
        item.button?.title=finished ? " 已结束" : " "+prefix+String(current+1)+" "+time
        item.button?.toolTip="IELTS · \(prefix)\(current+1) · "+(deadline != nil ? "计时中" : finished ? "已结束" : seconds==0 ? "时间到" : "已暂停")
    }
    private func menu(){
        let menu=NSMenu()
        func add(_ label:String,_ tag:Int){
            let entry=menu.addItem(withTitle:label,action:#selector(performCommand(_:)),keyEquivalent:"")
            entry.tag=tag
            entry.target=self
        }
        if here && !finished && seconds>0 {
            add(deadline == nil ? "开始 / 继续计时" : "暂停计时",-1)
            menu.addItem(.separator())
            for i in 0..<count {
                add((prefix=="T" ? "Task " : "P")+String(i+1),i)
                if i==current {menu.items.last?.state = .on}
            }
            menu.addItem(.separator())
        }
        add("显示伴随模式",-2)
        item.menu=menu
    }
    @objc private func performCommand(_ entry:NSMenuItem){
        guard let web else{return}
        if entry.tag == -2 {
            NSApp.activate(ignoringOtherApps:true)
            web.window?.deminiaturize(nil)
            web.window?.makeKeyAndOrderFront(nil)
            if !here { web.evaluateJavaScript("location.hash='/ielts/companion'") }
        } else {
            web.evaluateJavaScript("document.querySelector('[data-timer=\"\(entry.tag)\"]')?.click()")
        }
    }
    func test(_ command:Int)->String {
        if let entry=item.menu?.items.first(where:{$0.target === self && $0.tag==command}){performCommand(entry)}
        return item.button?.title ?? ""
    }
}
