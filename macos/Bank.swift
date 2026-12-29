import Foundation
import WebKit
import JavaScriptCore
import SQLite3
import CryptoKit
import UniformTypeIdentifiers

private final class Store {
    var db: OpaquePointer?
    init(_ file: URL) throws {
        guard sqlite3_open_v2(file.path,&db,SQLITE_OPEN_READWRITE,nil) == SQLITE_OK else {throw CocoaError(.fileReadUnknown)}
        sqlite3_busy_timeout(db,2500)
    }
    deinit { sqlite3_close(db) }
    func query(_ sql:String, _ raw:String) -> String {
        let failure = #"{"error":"本地题库读写失败，请检查磁盘空间和文件权限"}"#
        var stmt:OpaquePointer?
        guard sqlite3_prepare_v2(db,sql,-1,&stmt,nil)==SQLITE_OK else {return failure}
        defer {sqlite3_finalize(stmt)}
        guard let parameters=try? JSONDecoder().decode([String].self,from:Data(raw.utf8)) else {return failure}
        for (i,value) in parameters.enumerated(){
            guard sqlite3_bind_text(stmt,Int32(i+1),value,-1,unsafeBitCast(-1,to:sqlite3_destructor_type.self))==SQLITE_OK else {return failure}
        }
        var rows=[[String:String]]()
        while true {
            let rc=sqlite3_step(stmt)
            if rc==SQLITE_DONE {break}
            guard rc==SQLITE_ROW else {return failure}
            var row=[String:String]()
            for i in 0..<sqlite3_column_count(stmt){
                row[String(cString:sqlite3_column_name(stmt,i))]=String(cString:sqlite3_column_text(stmt,i))
            }
            rows.append(row)
        }
        let obj:[String:Any]=["rows":rows,"changes":Int(sqlite3_changes(db))]
        guard let data=try? JSONSerialization.data(withJSONObject:obj) else {return failure}
        return String(decoding:data,as:UTF8.self)
    }
}

@MainActor
final class BankBridge:NSObject,WKScriptMessageHandlerWithReply {
    private let ctx=JSContext()!
    private var clipIndex:[String:String]?
    private var bankStatus:String?
    private var mediaFolder:URL!
    private lazy var bar=TimerBar()
    private weak var mainWindow:NSWindow?
    private weak var attachedMainWindow:NSWindow?
    private weak var attachedWebView:WKWebView?
    private var timerPanel:NSPanel?
    init(resources:URL,smoke:Bool) throws {
        super.init()
        let fm=FileManager.default
        let base=smoke ? fm.temporaryDirectory.appendingPathComponent(UUID().uuidString) :
            try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("IELTS Review Lab")
        try fm.createDirectory(at:base,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        mediaFolder=base
        let file=base.appendingPathComponent("reading.sqlite")
        if !fm.fileExists(atPath:file.path){try fm.copyItem(at:resources.appendingPathComponent("seed.sqlite"),to:file)}
        let store=try Store(file)
        let papers=try JSONSerialization.jsonObject(with:Data(contentsOf:resources.appendingPathComponent("papers.json")))
        ctx.setObject(papers,forKeyedSubscript:"localPapers" as NSString)
        let query:@convention(block)(String,String)->String={sql,args in store.query(sql,args)}
        let uuid:@convention(block)()->String={UUID().uuidString}
        let hash:@convention(block)(String)->String={s in SHA256.hash(data:Data(s.utf8)).map{String(format:"%02x",$0)}.joined()}
        ctx.setObject(query,forKeyedSubscript:"queryNative" as NSString)
        ctx.setObject(uuid,forKeyedSubscript:"uuidNative" as NSString)
        ctx.setObject(hash,forKeyedSubscript:"hashNative" as NSString)
        ctx.evaluateScript(try String(contentsOf:resources.appendingPathComponent("engine.js"),encoding:.utf8))
        if let exception=ctx.exception {print(exception.toString() ?? "engine"); throw CocoaError(.fileReadCorruptFile)}
    }
    func attach(window:NSWindow,webView:WKWebView){
        attachedMainWindow=window
        attachedWebView=webView
        bar.attach(window:window,webView:webView)
    }
    var hasActiveExamSession:Bool { bar.hasActiveExamSession }
    func showMainWindow(){
        bar.showMainWindow()
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message:WKScriptMessage, replyHandler:@escaping (Any?,String?)->Void){
        guard message.frameInfo.isMainFrame,message.frameInfo.request.url?.isFileURL==true,
              var input=message.body as? [String:Any],let op=input["op"] as? String,
              ["list","start","get","save","submit","pickFile","pickAudio","media","copyTitle","checkpoint","companionApp","companionTitlePlans","pin","booklet","timer","testBar","examState","floatingTimer","examTestCommand","wordClip","wordBank","personalWords","jiufenHistory","jiufenReview"].contains(op) else {replyHandler(nil,"无效操作");return}
        do {
            if op=="wordClip" {
                var folder=mediaFolder!
                if CommandLine.arguments.contains("--smoke-test") && CommandLine.arguments.contains("--check-words") {
                    folder=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:false).appendingPathComponent("IELTS Review Lab")
                }
                let dir=folder.resolvingSymlinksInPath().appendingPathComponent("voices-v1",isDirectory:true)
                func read(_ name:String)->Data? {
                    let url=dir.appendingPathComponent(name)
                    guard url.resolvingSymlinksInPath().path==url.path,
                          let info=try? url.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey]),
                          info.isRegularFile==true, let size=info.fileSize, size>0, size<524288 else {return nil}
                    return try? Data(contentsOf:url)
                }
                if clipIndex==nil, let bytes=read("index.json") {
                    clipIndex=try? JSONDecoder().decode([String:String].self,from:bytes)
                }
                guard let region=input["region"] as? String, ["GB","US","AU"].contains(region),
                      let word=input["word"] as? String, let code=clipIndex?[word],
                      code.count==24, code.allSatisfy({$0.isHexDigit}),
                      let bytes=read("\(code)-\(region).mp3") else {replyHandler("",nil);return}
                replyHandler(bytes.base64EncodedString(),nil)
                return
            }
            if op=="wordBank" {
                if let cached=bankStatus { replyHandler(cached,nil); return }
                var folder=mediaFolder!
                if CommandLine.arguments.contains("--smoke-test") && CommandLine.arguments.contains("--check-words") {
                    folder=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:false).appendingPathComponent("IELTS Review Lab")
                }
                let dir=folder.resolvingSymlinksInPath().appendingPathComponent("voices-v1",isDirectory:true)
                let fm=FileManager.default
                func payload(_ ready:Bool,_ words:Int,_ clips:Int,_ reason:String)->String {
                    "{\"ready\":\(ready),\"words\":\(words),\"clips\":\(clips),\"reason\":\"\(reason)\"}"
                }
                guard let bytes=try? Data(contentsOf:dir.appendingPathComponent("index.json")),
                      let map=try? JSONDecoder().decode([String:String].self,from:bytes), !map.isEmpty else {
                    bankStatus=payload(false,0,0,"index-missing"); replyHandler(bankStatus,nil);return
                }
                var clips=0
                for (_,code) in map {
                    for region in ["GB","US","AU"] {
                        let file=dir.appendingPathComponent("\(code)-\(region).mp3").path
                        if let attrs=try? fm.attributesOfItem(atPath:file), let size=attrs[.size] as? NSNumber, size.intValue>0 { clips += 1 }
                    }
                }
                let ready=clips==map.count*3
                bankStatus=payload(ready,map.count,clips,ready ? "" : "clips-missing")
                replyHandler(bankStatus,nil)
                return
            }
            if op=="checkpoint" {
                guard let key=input["key"] as? String, ["pair.subjects.v1","pair.pulse.v1","pair.jiufen.v1","irl-exam-session-v1"].contains(key) else {replyHandler(nil,"key");return}
                let target=mediaFolder.appendingPathComponent(key+".json")
                if let text=input["text"] as? String {
                    let data=Data(text.utf8)
                    if text != "null", !(try JSONSerialization.jsonObject(with:data) is [String:Any]) {replyHandler(nil,"invalid");return}
                    try data.write(to:target,options:.atomic)
                    replyHandler("ok",nil)
                }else if FileManager.default.fileExists(atPath:target.path){
                    replyHandler(try String(contentsOf:target,encoding:.utf8),nil)
                }else{replyHandler("null",nil)}
                return
            }
            if op=="copyTitle" {
                guard let text=input["text"] as? String, !text.isEmpty else {replyHandler(nil,"缺少题名");return}
                let testing=CommandLine.arguments.contains("--smoke-test")
                let board=testing ? NSPasteboard.withUniqueName() : NSPasteboard.general
                defer { if testing { board.releaseGlobally() } }
                board.clearContents()
                let success=board.setString(text,forType:.string) && (!testing || board.string(forType:.string)==text)
                replyHandler(success ? "ok" : "failed",nil)
                return
            }
            if op=="jiufenReview" {
                guard let target=JiufenReview(input) else{replyHandler(nil,"无效记录");return}
                target.start(replyHandler);return
            }
            if op=="jiufenHistory" || op=="personalWords" {
                let personal=op=="personalWords"
                var folder=mediaFolder!
                if CommandLine.arguments.contains("--smoke-test") && CommandLine.arguments.contains(personal ? "--check-words" : "--check-history") {
                    folder=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:false).appendingPathComponent("IELTS Review Lab")
                }
                let file=folder.appendingPathComponent(personal ? "dictation-personal.json" : "jiufen-history.json")
                guard FileManager.default.fileExists(atPath:file.path) else {replyHandler("null",nil);return}
                guard try file.resourceValues(forKeys:[.isSymbolicLinkKey]).isSymbolicLink != true else {replyHandler(nil,"不支持链接文件");return}
                replyHandler(try String(contentsOf:file,encoding:.utf8),nil);return
            }
            if op=="examState" {
                let state=(input["state"] as? [String:Any]) ?? [:]
                bar.updateExamState(state,webView:message.webView ?? attachedWebView,mainWindow:mainWindow ?? attachedMainWindow)
                replyHandler("ok",nil);return
            }
            if op=="floatingTimer" {
                let enabled=(input["enabled"] as? Bool) ?? (input["on"] as? Bool) ?? false
                bar.setFloatingTimerEnabled(enabled,notifyEngine:false)
                replyHandler("{\"enabled\":\(bar.isFloatingTimerEnabled ? "true" : "false")}",nil);return
            }
            if op=="examTestCommand",CommandLine.arguments.contains("--smoke-test") {
                bar.runSmokeCommand(input) { payload in
                    replyHandler(payload,nil)
                }
                return
            }
            if op=="timer" {
                bar.update(input,message.webView ?? attachedWebView)
                replyHandler("{}",nil);return
            }
            if op=="testBar",CommandLine.arguments.contains("--smoke-test") {
                replyHandler(bar.test(input["command"] as? Int ?? -9),nil);return
            }
            if op=="companionApp" {
                let url=URL(fileURLWithPath:"/Applications/九分学长考雅机考平台.app")
                replyHandler(NSWorkspace.shared.open(url) ? "ok" : "missing",nil)
                return
            }
            if op=="companionTitlePlans" {
                guard let url=Bundle.main.resourceURL?.appendingPathComponent("companion-titles.json"),
                      let info=try? url.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]),
                      info.isRegularFile==true, info.isSymbolicLink != true,
                      let size=info.fileSize, size<=131072,
                      let text=try? String(contentsOf:url,encoding:.utf8) else {replyHandler("null",nil);return}
                replyHandler(text,nil);return
            }
            if op=="pin",let web=message.webView,let w=web.window {
                if input["on"] as? Bool==true {
                    if timerPanel == nil {
                        let area=w.screen?.visibleFrame ?? w.frame
                        let panel=NSPanel(contentRect:NSRect(x:area.maxX-420,y:area.maxY-540,width:410,height:510),
                            styleMask:[.titled,.resizable,.nonactivatingPanel],backing:.buffered,defer:false)
                        panel.title="IELTS · 伴随计时"
                        panel.isFloatingPanel=true
                        panel.hidesOnDeactivate=false
                        panel.level = .floating
                        panel.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.canJoinAllApplications]
                        panel.minSize=NSSize(width:360,height:360)
                        mainWindow=w
                        timerPanel=panel
                        w.contentView=nil
                        panel.contentView=web
                        panel.orderFrontRegardless()
                        w.orderOut(nil)
                    }
                } else if let main=mainWindow,let panel=timerPanel {
                    panel.contentView=nil
                    main.contentView=web
                    main.makeKeyAndOrderFront(nil)
                    panel.orderOut(nil)
                    timerPanel=nil
                    mainWindow=nil
                    bar.attach(window:main,webView:web)
                }
                replyHandler("{}",nil);return
            }
            if op=="booklet",let name=input["name"] as? String,["55","56","63"].contains(name){
                NSWorkspace.shared.open(Bundle.main.resourceURL!.appendingPathComponent(name+".pdf"))
                replyHandler("{}",nil);return
            }
            if op=="media",let token=input["token"] as? String {
                guard token.range(of:"^[a-f0-9]{64}[.](mp3|m4a|wav)$",options:.regularExpression) != nil else {replyHandler(nil,"音频标识无效");return}
                let audio=try Data(contentsOf:mediaFolder.appendingPathComponent(token))
                let mime=token.hasSuffix(".wav") ? "wav" : token.hasSuffix(".mp3") ? "mpeg" : "mp4"
                replyHandler("data:audio/"+mime+";base64,"+audio.base64EncodedString(),nil);return
            }
            var pending:(URL,Data)?
            if op=="pickFile" || op=="pickAudio" {
                let panel=NSOpenPanel()
                panel.allowedContentTypes=[.json]
                panel.message=op=="pickAudio" ? "先选已获授权的听力匹配题 JSON，再选择录音。" : "选择本人有权重组的阅读 JSON。仅在本地校验和导入。"
                guard panel.runModal() == .OK, let url=panel.url else {replyHandler("{}",nil);return}
                let data=try Data(contentsOf:url)
                input=["op":"importNative","payload":try JSONSerialization.jsonObject(with:data)]
                if op=="pickAudio" {
                    let sound=NSOpenPanel()
                    sound.allowedContentTypes=[.mp3,.wav,.mpeg4Audio]
                    sound.message="选择配套音频，最多 32 MB。将复制到本地题库。"
                    guard sound.runModal() == .OK,let src=sound.url else {replyHandler("{}",nil);return}
                    let ext=src.pathExtension.lowercased()
                    guard ["mp3","m4a","wav"].contains(ext),let size=try src.resourceValues(forKeys:[.fileSizeKey]).fileSize,size>0,size<=33554432 else {replyHandler(nil,"支持 32 MB 以内的 MP3、WAV、M4A");return}
                    let bytes=try Data(contentsOf:src)
                    let token=SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()+"."+ext
                    input["op"]="importAudio";input["media"]=token
                    pending=(mediaFolder.appendingPathComponent(token),bytes)
                }
            }
            if let (url,bytes)=pending,!FileManager.default.fileExists(atPath:url.path) {
                let check=String(decoding:try JSONSerialization.data(withJSONObject:input),as:UTF8.self)
                if let reason=ctx.objectForKeyedSubscript("checkAudio")?.call(withArguments:[check])?.toString(),!reason.isEmpty {replyHandler(nil,reason);return}
                try bytes.write(to:url,options:[.atomic])
            }
            let arg=String(decoding:try JSONSerialization.data(withJSONObject:input),as:UTF8.self)
            guard let result=ctx.objectForKeyedSubscript("performRequest")?.call(withArguments:[arg])?.toString() else {replyHandler(nil,"判分模块异常");return}
            replyHandler(result,nil)
        }catch{replyHandler(nil,"文件读取失败，请检查 JSON 格式。")}
    }
}
