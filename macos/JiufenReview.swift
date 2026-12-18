import Cocoa
import ApplicationServices

// Only press the named navigation controls in the installed client's main window.
struct JiufenReview {
    struct Node {
        let element: AXUIElement
        let role: String
        let label: String
        let help: String
        var button: Bool { role == "AXButton" }
    }
    let year:String, month:Int, day:Int, time:String, title:String, subject:String
    init?(_ request:[String:Any]) {
        guard let date=request["date"] as? String,let time=request["time"] as? String,
              let title=request["title"] as? String,!title.isEmpty,
              let subject=request["subject"] as? String,["听力","阅读"].contains(subject),
              date.range(of:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$",options:.regularExpression) != nil,
              time.range(of:"^[0-9]{2}:[0-9]{2}$",options:.regularExpression) != nil else{return nil}
        year=String(date.prefix(4))
        month=Int(date.dropFirst(5).prefix(2))!
        day=Int(date.suffix(2))!
        self.title=title
        self.time=time
        self.subject=subject
    }
    func attribute(_ node:AXUIElement,_ key:String)->CFTypeRef? {
        var value:CFTypeRef?
        guard AXUIElementCopyAttributeValue(node,key as CFString,&value) == .success else{return nil}
        return value
    }
    func page(_ root:AXUIElement)->[Node] {
        guard let windows=attribute(root,"AXWindows") as? [AXUIElement],
              let win=windows.first(where:{attribute($0,"AXTitle") as? String == "九分学长考雅机考平台"}) else{return []}
        var result=[Node](),budget=4000
        func walk(_ e:AXUIElement,_ depth:Int,_ inside:Bool) {
            guard depth<32,budget>0 else{return}
            budget-=1
            let role=attribute(e,"AXRole") as? String ?? ""
            let content=inside || role=="AXWebArea"
            if content && ["AXButton","AXStaticText","AXPopUpButton"].contains(role) {
                let keys=role=="AXStaticText" ? ["AXValue","AXTitle"] : ["AXTitle","AXDescription"]
                let label=keys.lazy.compactMap{attribute(e,$0) as? String}.first{!$0.isEmpty} ?? ""
                let help=role=="AXButton" ? attribute(e,"AXHelp") as? String ?? "" : ""
                result.append(Node(element:e,role:role,label:label,help:help))
                return
            }
            for child in attribute(e,"AXChildren") as? [AXUIElement] ?? [] {
                walk(child,depth+1,content)
                if result.last?.label.contains("答题回顾")==true || (result.last?.label=="统计" && !inside && depth>6) {break}
            }
        }
        walk(win,0,false)
        return result
    }
    func match(_ rows:[Node])->Node? {
        var found=[Node](),block=[String]()
        for node in rows {
            if node.label.contains(subject) && node.label.contains("单篇"){block=[]}
            if node.button && node.label=="查看上次结果" {
                let line=block.joined().filter{!$0.isWhitespace}
                let key=(subject+"单篇完成时间"+time+title).filter{!$0.isWhitespace}
                if let hit=line.range(of:key) {
                    let next=line[hit.upperBound...].first
                    if next==nil || next!.isASCII==false {found.append(node)}
                }
                block=[]
            }else if !node.button {block.append(node.label)}
        }
        return found.count==1 ? found[0] : nil
    }
    func open(_ pid:pid_t)->String {
        let root=AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(root,1)
        var stats=false,history=false,selected=false,opened=false
        for _ in 0..<18 {
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid else{return "九分学长不在前台，已暂停定位。"}
            let rows=page(root)
            if rows.contains(where:{$0.label.contains("答题回顾")}) {
                return opened ? "已进入答题回顾" : "请先退出当前解析，返回九分学长目录。"
            }
            var target:Node?
            let dateLabel="\(month) 月 \(day) 日（"
            if opened { /* wait for navigation */ }
            else if rows.contains(where:{$0.label.contains(dateLabel)}) {
                target=match(rows)
                if target != nil { opened=true }
            } else if rows.contains(where:{$0.label.contains("查看上次结果")}) {
                if !selected {
                    var correctMonth=false
                    for node in rows {
                        if node.label.contains(" 年 ") && node.label.contains(" 月"){
                            correctMonth=node.label.contains("\(year) 年 \(month) 月")
                        }
                        if correctMonth && node.button && node.help.hasPrefix("\(month)月\(day)日 · "){
                            target=node;selected=true;break
                        }
                    }
                }
            } else if let tab=rows.first(where:{$0.button && $0.label.hasPrefix("听阅历史")}){
                if !history { target=tab;history=true }
            } else if !stats,let tab=rows.first(where:{$0.button && $0.label=="统计"}) {
                target=tab;stats=true
            }
            if let node=target {
                guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,
                      AXUIElementPerformAction(node.element,kAXPressAction as CFString) == .success else{return "页面已改变，未继续操作。"}
            }
            Thread.sleep(forTimeInterval:target == nil ? 0.28 : 0.7)
        }
        return "未能确认目标解析，请按卡片中的日期、时间和篇名查看。"
    }
    @MainActor func start(_ reply:@escaping (Any?,String?)->Void) {
        guard AXIsProcessTrusted() else {
            reply("请在系统设置 → 隐私与安全性 → 辅助功能中允许当前版本的 IELTS Review Lab，再点击本次解析。",nil);return
        }
        guard let app=NSRunningApplication.runningApplications(withBundleIdentifier:"com.9fnnn.ielts").first,
              app.bundleURL?.path=="/Applications/九分学长考雅机考平台.app" else {
            reply("请先打开九分学长并完成登录。",nil);return
        }
        let pid=app.processIdentifier
        if #available(macOS 14,*) { NSApp.yieldActivation(to:app) }
        guard let bundle=app.bundleURL,NSWorkspace.shared.open(bundle) else {reply("无法打开九分学长",nil);return}
        DispatchQueue.global(qos:.userInitiated).asyncAfter(deadline:.now()+0.45) {
            let msg=self.open(pid)
            DispatchQueue.main.async {reply(msg,nil)}
        }
    }
}
