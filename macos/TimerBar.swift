import Cocoa
import WebKit

private struct ExamBarState {
    var sessionId: String?
    var revision: Int = 0
    var subject: String = "reading"
    var examTitle: String = ""
    var environment: String = "native"
    var mode: String = "strict"
    var currentSection: Int = 0
    var sectionCount: Int = 3
    var sectionLabels: [String] = ["Passage 1", "Passage 2", "Passage 3"]
    var durationMs: Double = 3_600_000
    var elapsedMs: Double = 0
    var remainingMs: Double = 3_600_000
    var sectionElapsedMs: [Double] = [0, 0, 0]
    var status: String = "idle"
    var difficultyCount: Int = 0
    var floatingTimerEnabled: Bool = false
    // Full 3-subject runner (listening → reading → writing): strict mode forbids pause/finish,
    // and only the currently displayed section may be selected from the menu.
    var isFullExam: Bool = false
    // "remaining" (default countdown), "elapsed" (audio-driven stage with unknown total),
    // or "hidden" (show the section code only).
    var timeDisplay: String = "remaining"

    var isActiveSession: Bool {
        status == "running" || status == "paused"
    }

    var subjectIcon: String {
        switch subject {
        case "listening": return "🎧"
        case "writing": return "✍️"
        default: return "📖"
        }
    }

    var shortPrefix: String {
        switch subject {
        case "listening": return "L"
        case "writing": return "T"
        default: return "R"
        }
    }

    var subjectDisplayName: String {
        switch subject {
        case "listening": return "听力"
        case "writing": return "写作"
        default: return "阅读"
        }
    }

    var previousSectionTitle: String {
        switch subject {
        case "listening": return "上一部分"
        case "writing": return "上一任务"
        default: return "上一篇"
        }
    }

    var nextSectionTitle: String {
        switch subject {
        case "listening": return "下一部分"
        case "writing": return "下一任务"
        default: return "下一篇"
        }
    }

    static func defaultSectionLabels(for subject: String) -> [String] {
        switch subject {
        case "listening": return ["Part 1", "Part 2", "Part 3", "Part 4"]
        case "writing": return ["Task 1", "Task 2"]
        default: return ["Passage 1", "Passage 2", "Passage 3"]
        }
    }

    static func defaultDurationMs(for subject: String) -> Double {
        subject == "listening" ? 1_800_000 : 3_600_000
    }

    static func normalizeTimeDisplay(_ raw: String?) -> String {
        switch raw {
        case "elapsed": return "elapsed"
        case "hidden": return "hidden"
        default: return "remaining"
        }
    }
}

@MainActor
private final class FloatingTimerPillController: NSObject {
    private var panel: NSPanel?
    private var titleLabel: NSTextField?
    private var toggleButton: NSButton?
    private var markButton: NSButton?
    private var hasPositioned = false

    private let onTogglePause: () -> Void
    private let onMarkDifficulty: () -> Void
    private let onClose: () -> Void

    init(
        onTogglePause: @escaping () -> Void,
        onMarkDifficulty: @escaping () -> Void,
        onClose: @escaping () -> Void
    ) {
        self.onTogglePause = onTogglePause
        self.onMarkDifficulty = onMarkDifficulty
        self.onClose = onClose
        super.init()
    }

    var isVisible: Bool {
        panel?.isVisible == true
    }

    private func ensurePanel() -> NSPanel {
        if let existing = panel {
            return existing
        }
        let rect = NSRect(x: 0, y: 0, width: 236, height: 38)
        let floating = NSPanel(
            contentRect: rect,
            styleMask: [.nonactivatingPanel, .borderless],
            backing: .buffered,
            defer: false
        )
        floating.isFloatingPanel = true
        floating.becomesKeyOnlyIfNeeded = true
        floating.hidesOnDeactivate = false
        floating.level = .floating
        floating.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        floating.isMovableByWindowBackground = true
        floating.backgroundColor = .clear
        floating.isOpaque = false
        floating.hasShadow = true

        let effect = NSVisualEffectView(frame: rect)
        effect.material = .hudWindow
        effect.blendingMode = .behindWindow
        effect.state = .active
        effect.wantsLayer = true
        effect.layer?.cornerRadius = 19
        effect.layer?.masksToBounds = true
        effect.layer?.borderWidth = 0.5
        effect.layer?.borderColor = NSColor.separatorColor.withAlphaComponent(0.4).cgColor

        let label = NSTextField(labelWithString: "IELTS")
        label.font = .monospacedDigitSystemFont(ofSize: 13, weight: .semibold)
        label.textColor = .labelColor
        label.lineBreakMode = .byTruncatingTail
        label.setContentHuggingPriority(.defaultLow, for: .horizontal)

        let pauseBtn = makePillButton(title: "⏸", toolTip: "暂停 / 继续", action: #selector(handleTogglePause))
        let markBtn = makePillButton(title: "⚑", toolTip: "标记当前卡点", action: #selector(handleMarkDifficulty))
        let closeBtn = makePillButton(title: "×", toolTip: "关闭悬浮倒计时", action: #selector(handleClose))

        let stack = NSStackView(views: [label, pauseBtn, markBtn, closeBtn])
        stack.orientation = .horizontal
        stack.alignment = .centerY
        stack.spacing = 6
        stack.edgeInsets = NSEdgeInsets(top: 6, left: 12, bottom: 6, right: 10)
        stack.translatesAutoresizingMaskIntoConstraints = false

        effect.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: effect.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: effect.trailingAnchor),
            stack.topAnchor.constraint(equalTo: effect.topAnchor),
            stack.bottomAnchor.constraint(equalTo: effect.bottomAnchor),
        ])

        floating.contentView = effect
        self.panel = floating
        self.titleLabel = label
        self.toggleButton = pauseBtn
        self.markButton = markBtn
        return floating
    }

    private func makePillButton(title: String, toolTip: String, action: Selector) -> NSButton {
        let button = NSButton(title: title, target: self, action: action)
        button.isBordered = false
        button.font = .systemFont(ofSize: 13, weight: .medium)
        button.toolTip = toolTip
        button.setContentHuggingPriority(.required, for: .horizontal)
        button.widthAnchor.constraint(equalToConstant: 22).isActive = true
        return button
    }

    func update(title: String, status: String, visible: Bool) {
        if !visible {
            panel?.orderOut(nil)
            return
        }
        let floating = ensurePanel()
        titleLabel?.stringValue = title
        let active = status == "running" || status == "paused"
        toggleButton?.title = status == "running" ? "⏸" : "▶"
        toggleButton?.toolTip = status == "running" ? "暂停考试" : "继续考试"
        toggleButton?.isEnabled = active
        markButton?.isEnabled = active

        if !hasPositioned, let frame = (NSScreen.main ?? NSScreen.screens.first)?.visibleFrame {
            let origin = NSPoint(x: frame.maxX - floating.frame.width - 18, y: frame.maxY - floating.frame.height - 14)
            floating.setFrameOrigin(origin)
            hasPositioned = true
        }
        if !floating.isVisible {
            floating.orderFrontRegardless()
        }
    }

    @objc private func handleTogglePause() { onTogglePause() }
    @objc private func handleMarkDifficulty() { onMarkDifficulty() }
    @objc private func handleClose() { onClose() }
}

@MainActor
private final class FullScreenGuideViewController: NSViewController {
    private let floatingEnabled: Bool
    private let onEnableFloating: () -> Void
    private let onClose: () -> Void

    init(floatingEnabled: Bool, onEnableFloating: @escaping () -> Void, onClose: @escaping () -> Void) {
        self.floatingEnabled = floatingEnabled
        self.onEnableFloating = onEnableFloating
        self.onClose = onClose
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override func loadView() {
        let root = NSView(frame: NSRect(x: 0, y: 0, width: 320, height: 196))

        let heading = NSTextField(labelWithString: "全屏菜单栏说明")
        heading.font = .systemFont(ofSize: 14, weight: .semibold)

        let body = NSTextField(wrappingLabelWithString:
            "macOS 全屏应用下菜单栏默认自动隐藏，移到屏幕顶部可唤出。\n\n" +
            "如需在全屏中始终显示菜单栏，请前往：\n" +
            "系统设置 → 控制中心 → 自动隐藏和显示菜单栏 → 永不\n\n" +
            "也可直接开启「紧凑悬浮倒计时（全屏备用）」。本应用不会修改你的 macOS 系统设置。"
        )
        body.font = .systemFont(ofSize: 12)
        body.textColor = .secondaryLabelColor
        body.preferredMaxLayoutWidth = 288

        var buttons: [NSView] = []
        if !floatingEnabled {
            let enableBtn = NSButton(title: "开启悬浮倒计时", target: self, action: #selector(handleEnableFloating))
            enableBtn.bezelStyle = .rounded
            buttons.append(enableBtn)
        }
        let closeBtn = NSButton(title: "知道了", target: self, action: #selector(handleClose))
        closeBtn.bezelStyle = .rounded
        closeBtn.keyEquivalent = "\r"
        buttons.append(closeBtn)

        let actionRow = NSStackView(views: buttons)
        actionRow.orientation = .horizontal
        actionRow.alignment = .centerY
        actionRow.spacing = 8

        let stack = NSStackView(views: [heading, body, actionRow])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 10
        stack.edgeInsets = NSEdgeInsets(top: 14, left: 16, bottom: 14, right: 16)
        stack.translatesAutoresizingMaskIntoConstraints = false

        root.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            stack.topAnchor.constraint(equalTo: root.topAnchor),
            stack.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            root.widthAnchor.constraint(equalToConstant: 320),
        ])
        self.view = root
    }

    @objc private func handleEnableFloating() { onEnableFloating() }
    @objc private func handleClose() { onClose() }
}

@MainActor
final class TimerBar: NSObject, NSMenuDelegate {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let statusMenu = NSMenu()
    // Smoke runs (isolated native acceptance scripts) must never occupy the user's
    // real menu bar slot, so they neither persist an autosave name nor show the item.
    private let smokeMode = CommandLine.arguments.contains("--smoke-test")
        || CommandLine.arguments.contains("--full-exam-smoke")
        || CommandLine.arguments.contains("--continuous-smoke")
    private weak var web: WKWebView?
    private weak var mainWindow: NSWindow?
    private var ticker: Timer?

    private var examState = ExamBarState()
    private var hasAuthoritativeState = false
    private var anchorUptime: TimeInterval = ProcessInfo.processInfo.systemUptime
    private var anchorRemainingMs: Double = 3_600_000
    private var anchorSectionElapsedMs: [Double] = [0, 0, 0]

    // Legacy `op: "timer"` fallback state (only used before authoritative examState arrives)
    private var legacyModeActive = false
    private var legacyHere = false
    private var legacyPrefix = "R"
    private var legacyCurrent = 0
    private var legacyCount = 0
    private var legacyFinished = false
    private var legacySeconds = 0
    private var legacyDeadline: TimeInterval?

    private var helpPopover: NSPopover?
    private var fallbackHelpPanel: NSPanel?

    private lazy var floatingPill = FloatingTimerPillController(
        onTogglePause: { [weak self] in self?.togglePauseCommand(completion: nil) },
        onMarkDifficulty: { [weak self] in self?.dispatchExamCommand(["type": "MARK_DIFFICULTY"], completion: nil) },
        onClose: { [weak self] in self?.setFloatingTimerEnabled(false, notifyEngine: true) }
    )

    override init() {
        super.init()
        if smokeMode {
            // Leave the user's actual menu bar untouched: no autosaveName (which
            // would rebind their saved status-item slot) and no visible item.
            item.isVisible = false
        } else {
            // Persist the status item's slot so the user can drag it out from behind
            // other apps' notch overlays and macOS restores the position on relaunch.
            item.autosaveName = "IELTSReviewLabMenuBarTimer"
        }
        item.button?.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
        item.button?.imagePosition = .imageLeading
        statusMenu.delegate = self
        statusMenu.autoenablesItems = false
        item.menu = statusMenu
        if smokeMode { item.isVisible = false }
        refreshDisplay()
        populateMenu(statusMenu)
        if smokeMode { item.isVisible = false }
    }

    var hasActiveExamSession: Bool {
        hasAuthoritativeState && examState.isActiveSession
    }

    var isFloatingTimerEnabled: Bool {
        examState.floatingTimerEnabled
    }

    func attach(window: NSWindow?, webView: WKWebView?) {
        if let window { mainWindow = window }
        if let webView { web = webView }
    }

    func showMainWindow() {
        NSApp.activate(ignoringOtherApps: true)
        let targetWindow = mainWindow ?? web?.window
        targetWindow?.deminiaturize(nil)
        targetWindow?.makeKeyAndOrderFront(nil)
    }

    func updateExamState(_ input: [String: Any], webView: WKWebView?, mainWindow: NSWindow?) {
        attach(window: mainWindow, webView: webView)

        let incomingSessionId = input["sessionId"] as? String
        let incomingRevision = intValue(input["revision"]) ?? 0
        if hasAuthoritativeState,
           let currentId = examState.sessionId,
           let nextId = incomingSessionId,
           currentId == nextId,
           incomingRevision <= examState.revision {
            return
        }

        let subjectRaw = input["subject"] as? String ?? "reading"
        let subject = ["reading", "listening", "writing"].contains(subjectRaw) ? subjectRaw : "reading"
        let defaultLabels = ExamBarState.defaultSectionLabels(for: subject)
        let sectionCount = max(1, min(6, intValue(input["sectionCount"]) ?? defaultLabels.count))

        var sectionLabels = (input["sectionLabels"] as? [String]) ?? defaultLabels
        if sectionLabels.count != sectionCount {
            sectionLabels = (0..<sectionCount).map { idx in
                idx < defaultLabels.count ? defaultLabels[idx] : "Section \(idx + 1)"
            }
        }

        let durationMs = max(1000, min(10_800_000, doubleValue(input["durationMs"]) ?? ExamBarState.defaultDurationMs(for: subject)))
        let rawSectionElapsed = arrayDoubleValues(input["sectionElapsedMs"])
        var sectionElapsed = Array(repeating: 0.0, count: sectionCount)
        for i in 0..<sectionCount {
            if i < rawSectionElapsed.count {
                sectionElapsed[i] = max(0, min(durationMs, rawSectionElapsed[i]))
            }
        }

        let elapsedMs = max(0, min(durationMs, doubleValue(input["elapsedMs"]) ?? sectionElapsed.reduce(0, +)))
        let remainingMs = max(0, min(durationMs, doubleValue(input["remainingMs"]) ?? (durationMs - elapsedMs)))
        let currentSection = max(0, min(sectionCount - 1, intValue(input["currentSection"]) ?? 0))
        let statusRaw = input["status"] as? String ?? "idle"
        let status = ["idle", "running", "paused", "finished", "expired"].contains(statusRaw) ? statusRaw : "idle"

        examState = ExamBarState(
            sessionId: incomingSessionId,
            revision: incomingRevision,
            subject: subject,
            examTitle: (input["examTitle"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
            environment: input["environment"] as? String ?? "native",
            mode: input["mode"] as? String ?? "strict",
            currentSection: currentSection,
            sectionCount: sectionCount,
            sectionLabels: sectionLabels,
            durationMs: durationMs,
            elapsedMs: elapsedMs,
            remainingMs: remainingMs,
            sectionElapsedMs: sectionElapsed,
            status: status,
            difficultyCount: max(0, intValue(input["difficultyCount"]) ?? 0),
            floatingTimerEnabled: input["floatingTimerEnabled"] as? Bool ?? examState.floatingTimerEnabled,
            isFullExam: input["fullExam"] as? Bool ?? false,
            timeDisplay: ExamBarState.normalizeTimeDisplay(input["timeDisplay"] as? String)
        )

        hasAuthoritativeState = true
        legacyModeActive = false
        anchorUptime = ProcessInfo.processInfo.systemUptime
        anchorRemainingMs = remainingMs
        anchorSectionElapsedMs = sectionElapsed

        updateTicker()
        refreshDisplay()
        populateMenu(statusMenu)
    }

    // Backwards-compatible handler for legacy `op: "timer"` messages.
    func update(_ input: [String: Any], _ view: WKWebView?) {
        if let view { web = view }
        if hasAuthoritativeState && examState.status != "idle" {
            return
        }

        legacyModeActive = true
        legacyHere = input["here"] as? Bool == true
        if legacyHere {
            switch input["mode"] as? String {
            case "writing": legacyPrefix = "T"
            case "listening": legacyPrefix = "L"
            default: legacyPrefix = "R"
            }
            legacyCurrent = max(0, intValue(input["index"]) ?? 0)
            legacyCount = min(4, max(0, intValue(input["count"]) ?? 0))
            legacyFinished = input["finished"] as? Bool == true
            legacySeconds = min(10800, max(0, intValue(input["seconds"]) ?? 0))
            legacyDeadline = doubleValue(input["deadline"]).map { $0 / 1000.0 }
        }
        updateTicker()
        refreshDisplay()
        populateMenu(statusMenu)
    }

    func setFloatingTimerEnabled(_ enabled: Bool, notifyEngine: Bool) {
        examState.floatingTimerEnabled = enabled
        refreshDisplay()
        populateMenu(statusMenu)
        if notifyEngine {
            dispatchExamCommand(["type": "SET_FLOATING_TIMER", "payload": ["enabled": enabled]], completion: nil)
        }
    }

    // Backwards-compatible smoke helper for `op: "testBar"` (dispatches structured commands only).
    func test(_ command: Int) -> String {
        let beforeTitle = item.button?.title ?? ""
        if command == -2 {
            showMainWindow()
        } else if command == -1 {
            togglePauseCommand(completion: nil)
        } else if command >= 0 {
            dispatchExamCommand(["type": "SELECT_SECTION", "payload": ["section": command]], completion: nil)
        }
        return beforeTitle
    }

    // Smoke-test helper for `op: "examTestCommand"` (tests menu bar commands independent of companion DOM).
    func runSmokeCommand(_ input: [String: Any], completion: @escaping (String) -> Void) {
        let action = (input["action"] as? String ?? "INSPECT").uppercased()
        let replySnapshot: (Bool) -> Void = { [weak self] dispatched in
            guard let self else {
                completion("{\"dispatched\":false}")
                return
            }
            self.populateMenu(self.statusMenu)
            let payload: [String: Any] = [
                "dispatched": dispatched,
                "title": self.item.button?.title ?? "",
                "status": self.examState.status,
                "currentSection": self.examState.currentSection,
                "floatingEnabled": self.examState.floatingTimerEnabled,
                "floatingVisible": self.floatingPill.isVisible,
                "menuTitles": self.statusMenu.items.map { $0.isSeparatorItem ? "---" : $0.title },
            ]
            if let data = try? JSONSerialization.data(withJSONObject: payload),
               let json = String(data: data, encoding: .utf8) {
                completion(json)
            } else {
                completion("{\"dispatched\":\(dispatched ? "true" : "false")}")
            }
        }

        switch action {
        case "INSPECT":
            replySnapshot(true)
        case "PAUSE":
            dispatchExamCommand(["type": "PAUSE"], completion: replySnapshot)
        case "RESUME":
            dispatchExamCommand(["type": "RESUME"], completion: replySnapshot)
        case "TOGGLE_PAUSE":
            togglePauseCommand(completion: replySnapshot)
        case "SELECT_SECTION":
            let sec = intValue(input["section"]) ?? 0
            dispatchExamCommand(["type": "SELECT_SECTION", "payload": ["section": sec]], completion: replySnapshot)
        case "PREVIOUS_SECTION":
            dispatchExamCommand(["type": "PREVIOUS_SECTION"], completion: replySnapshot)
        case "NEXT_SECTION":
            dispatchExamCommand(["type": "NEXT_SECTION"], completion: replySnapshot)
        case "MARK_DIFFICULTY":
            let note = input["note"] as? String ?? ""
            dispatchExamCommand(["type": "MARK_DIFFICULTY", "payload": ["note": note]], completion: replySnapshot)
        case "FINISH":
            dispatchExamCommand(["type": "FINISH"], completion: replySnapshot)
        case "SET_FLOATING_TIMER", "TOGGLE_FLOATING_TIMER":
            let nextEnabled = (input["enabled"] as? Bool) ?? !examState.floatingTimerEnabled
            examState.floatingTimerEnabled = nextEnabled
            refreshDisplay()
            populateMenu(statusMenu)
            dispatchExamCommand(["type": "SET_FLOATING_TIMER", "payload": ["enabled": nextEnabled]], completion: replySnapshot)
        default:
            replySnapshot(false)
        }
    }

    func menuWillOpen(_ menu: NSMenu) {
        refreshDisplay()
        populateMenu(menu)
    }

    private func updateTicker() {
        ticker?.invalidate()
        ticker = nil

        let shouldTick = (hasAuthoritativeState && examState.status == "running")
            || (legacyModeActive && legacyDeadline != nil)
        guard shouldTick else { return }

        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.refreshDisplay()
            }
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    private func liveTimings() -> (remainingMs: Double, sectionElapsedMs: [Double], totalElapsedMs: Double) {
        if examState.status != "running" {
            return (examState.remainingMs, examState.sectionElapsedMs, examState.elapsedMs)
        }
        let deltaMs = max(0, (ProcessInfo.processInfo.systemUptime - anchorUptime) * 1000.0)
        let applied = min(anchorRemainingMs, deltaMs)
        var sections = anchorSectionElapsedMs
        if examState.currentSection >= 0 && examState.currentSection < sections.count {
            sections[examState.currentSection] += applied
        }
        let remaining = max(0, anchorRemainingMs - applied)
        let elapsed = min(examState.durationMs, max(0, examState.durationMs - remaining))
        return (remaining, sections, elapsed)
    }

    private func refreshDisplay() {
        if smokeMode && item.isVisible {
            item.isVisible = false
        }
        if legacyModeActive && !hasAuthoritativeState {
            if let end = legacyDeadline {
                legacySeconds = Int(min(10800, max(0, ceil(end - Date().timeIntervalSince1970))))
                if legacySeconds == 0 {
                    ticker?.invalidate()
                    ticker = nil
                    legacyDeadline = nil
                    populateMenu(statusMenu)
                }
            }
            let time = formatSeconds(legacySeconds)
            item.button?.image = NSImage(systemSymbolName: "timer", accessibilityDescription: "雅思伴随计时")
            if legacyHere {
                // An expired legacy countdown (deadline reached, not marked finished)
                // must not leave a stale "R1 00:00" pinned in the menu bar.
                let expired = !legacyFinished && legacySeconds == 0 && legacyDeadline == nil
                item.button?.title = legacyFinished || expired ? " 已结束" : " \(legacyPrefix)\(legacyCurrent + 1) \(time)"
                item.button?.toolTip = "IELTS · \(legacyPrefix)\(legacyCurrent + 1)"
            } else {
                item.button?.title = ""
                item.button?.toolTip = "IELTS Review Lab · 伴随计时未运行"
            }
            floatingPill.update(title: item.button?.title ?? "IELTS", status: "idle", visible: false)
            return
        }

        let live = liveTimings()
        let remSec = Int(min(10800, max(0, ceil(live.remainingMs / 1000.0))))
        let sectionCode = "\(examState.shortPrefix)\(examState.currentSection + 1)"
        let timeText: String
        switch examState.timeDisplay {
        case "elapsed":
            let currentElapsed = examState.currentSection < live.sectionElapsedMs.count
                ? live.sectionElapsedMs[examState.currentSection]
                : 0
            timeText = formatSeconds(Int(floor(currentElapsed / 1000.0)))
        case "hidden":
            timeText = ""
        default:
            timeText = formatSeconds(remSec)
        }

        let title: String
        let tooltip: String
        switch examState.status {
        case "running":
            item.button?.image = nil
            title = timeText.isEmpty ? sectionCode : "\(sectionCode) \(timeText)"
            tooltip = "IELTS · \(examState.examTitle.isEmpty ? examState.subjectDisplayName : examState.examTitle) · 计时中"
        case "paused":
            item.button?.image = nil
            title = timeText.isEmpty ? "⏸ \(sectionCode)" : "⏸ \(sectionCode) \(timeText)"
            tooltip = "IELTS · \(examState.examTitle.isEmpty ? examState.subjectDisplayName : examState.examTitle) · 已暂停"
        case "finished":
            item.button?.image = nil
            title = "✓ 已结束"
            tooltip = "IELTS · 考试已结束"
        case "expired":
            item.button?.image = nil
            title = "⏰ 时间到"
            tooltip = "IELTS · 考试时间到"
        default:
            item.button?.image = NSImage(systemSymbolName: "timer", accessibilityDescription: "IELTS 考试计时")
            title = ""
            tooltip = "IELTS Review Lab · 待开始"
        }

        item.button?.title = title
        item.button?.toolTip = tooltip

        let pillTitle = examState.status == "idle" ? "IELTS · 待开始" : title
        floatingPill.update(title: pillTitle, status: examState.status, visible: examState.floatingTimerEnabled)
    }

    private func populateMenu(_ menu: NSMenu) {
        menu.removeAllItems()

        if legacyModeActive && !hasAuthoritativeState {
            populateLegacyMenu(menu)
            return
        }

        let live = liveTimings()
        let remText = formatSeconds(Int(min(10800, max(0, ceil(live.remainingMs / 1000.0)))))

        if examState.isActiveSession {
            let headerTitle = examState.examTitle.isEmpty
                ? "\(examState.subjectDisplayName)考试 · \(examState.mode == "strict" ? "严格模式" : "练习模式")"
                : examState.examTitle
            addDisabledInfo(menu, headerTitle)

            let currentSecElapsed = examState.currentSection < live.sectionElapsedMs.count
                ? live.sectionElapsedMs[examState.currentSection]
                : 0
            let currentElapsedText = formatSeconds(Int(floor(currentSecElapsed / 1000.0)))
            let markSuffix = examState.difficultyCount > 0 ? " · 卡点 \(examState.difficultyCount)" : ""
            switch examState.timeDisplay {
            case "hidden":
                if examState.difficultyCount > 0 {
                    addDisabledInfo(menu, "卡点 \(examState.difficultyCount)")
                }
            case "elapsed":
                addDisabledInfo(menu, "当前段用时 \(currentElapsedText)\(markSuffix)")
            default:
                addDisabledInfo(menu, "总剩余 \(remText) · 当前段用时 \(currentElapsedText)\(markSuffix)")
            }

            menu.addItem(.separator())

            // Full exam strict mode: only the displayed section may be selected,
            // and pause/switch/mark/finish live in the app UI, not the menu bar.
            let lockToDisplayed = examState.isFullExam && examState.mode == "strict"
            for i in 0..<examState.sectionCount {
                let secElapsed = i < live.sectionElapsedMs.count ? live.sectionElapsedMs[i] : 0
                let label = i < examState.sectionLabels.count ? examState.sectionLabels[i] : "Section \(i + 1)"
                let marker: String
                if i == examState.currentSection {
                    marker = "●"
                } else if secElapsed > 0 {
                    marker = "✓"
                } else {
                    marker = "○"
                }
                let entry = addActionItem(
                    menu,
                    "\(marker) \(label) · \(formatSeconds(Int(floor(secElapsed / 1000.0))))",
                    action: #selector(selectSectionFromMenu(_:)),
                    tag: i
                )
                entry.isEnabled = !lockToDisplayed || i == examState.currentSection
                entry.state = i == examState.currentSection ? .on : .off
            }

            menu.addItem(.separator())

            if !lockToDisplayed {
                addActionItem(
                    menu,
                    examState.status == "running" ? "暂停" : "继续",
                    action: #selector(togglePauseFromMenu(_:))
                )

                let prevItem = addActionItem(
                    menu,
                    examState.previousSectionTitle,
                    action: #selector(previousSectionFromMenu(_:))
                )
                prevItem.isEnabled = examState.currentSection > 0

                let nextItem = addActionItem(
                    menu,
                    examState.nextSectionTitle,
                    action: #selector(nextSectionFromMenu(_:))
                )
                nextItem.isEnabled = examState.currentSection + 1 < examState.sectionCount
            }

            if !examState.isFullExam {
                let markTitle = examState.difficultyCount > 0
                    ? "标记当前卡点（已标 \(examState.difficultyCount)）"
                    : "标记当前卡点"
                addActionItem(menu, markTitle, action: #selector(markDifficultyFromMenu(_:)))
            }

            menu.addItem(.separator())
            appendSharedMenuFooter(menu)
            if !examState.isFullExam {
                addActionItem(menu, "结束考试", action: #selector(finishExamFromMenu(_:)))
            }
            return
        }

        if examState.status == "finished" || examState.status == "expired" {
            let statusLabel = examState.status == "expired" ? "时间到" : "已结束"
            let headerTitle = examState.examTitle.isEmpty
                ? "\(examState.subjectDisplayName)考试 · \(statusLabel)"
                : "\(examState.examTitle) · \(statusLabel)"
            addDisabledInfo(menu, headerTitle)
            let totalElapsedText = formatSeconds(Int(floor(live.totalElapsedMs / 1000.0)))
            let markSuffix = examState.difficultyCount > 0 ? " · 卡点 \(examState.difficultyCount)" : ""
            addDisabledInfo(menu, "总用时 \(totalElapsedText)\(markSuffix)")
            menu.addItem(.separator())
            for i in 0..<examState.sectionCount {
                let secElapsed = i < live.sectionElapsedMs.count ? live.sectionElapsedMs[i] : 0
                let label = i < examState.sectionLabels.count ? examState.sectionLabels[i] : "Section \(i + 1)"
                let marker = secElapsed > 0 ? "✓" : "○"
                addDisabledInfo(menu, "\(marker) \(label) · \(formatSeconds(Int(floor(secElapsed / 1000.0))))")
            }
            menu.addItem(.separator())
            appendSharedMenuFooter(menu)
            return
        }

        addDisabledInfo(menu, "当前无进行中的考试")
        menu.addItem(.separator())
        appendSharedMenuFooter(menu)
    }

    private func populateLegacyMenu(_ menu: NSMenu) {
        if legacyHere && !legacyFinished && legacySeconds > 0 {
            addActionItem(
                menu,
                legacyDeadline == nil ? "继续" : "暂停",
                action: #selector(togglePauseFromMenu(_:)),
                tag: -1
            )
            menu.addItem(.separator())
            for i in 0..<legacyCount {
                let prefixLabel = legacyPrefix == "T" ? "Task " : "P"
                let entry = addActionItem(menu, "\(prefixLabel)\(i + 1)", action: #selector(selectSectionFromMenu(_:)), tag: i)
                if i == legacyCurrent { entry.state = .on }
            }
            menu.addItem(.separator())
        }
        appendSharedMenuFooter(menu)
    }

    private func appendSharedMenuFooter(_ menu: NSMenu) {
        let floatingItem = addActionItem(
            menu,
            "紧凑悬浮倒计时（全屏备用）",
            action: #selector(toggleFloatingTimerFromMenu(_:))
        )
        floatingItem.state = examState.floatingTimerEnabled ? .on : .off

        addActionItem(menu, "全屏菜单栏说明", action: #selector(showFullScreenGuideFromMenu(_:)))
        addActionItem(menu, "打开主界面", action: #selector(openMainWindowFromMenu(_:)), tag: -2)
    }

    @discardableResult
    private func addDisabledInfo(_ menu: NSMenu, _ title: String) -> NSMenuItem {
        let entry = menu.addItem(withTitle: title, action: nil, keyEquivalent: "")
        entry.isEnabled = false
        return entry
    }

    @discardableResult
    private func addActionItem(_ menu: NSMenu, _ title: String, action: Selector, tag: Int = 0) -> NSMenuItem {
        let entry = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
        entry.target = self
        entry.tag = tag
        entry.isEnabled = true
        return entry
    }

    @objc private func selectSectionFromMenu(_ sender: NSMenuItem) {
        dispatchExamCommand(["type": "SELECT_SECTION", "payload": ["section": sender.tag]], completion: nil)
    }

    @objc private func togglePauseFromMenu(_ sender: NSMenuItem) {
        togglePauseCommand(completion: nil)
    }

    @objc private func previousSectionFromMenu(_ sender: NSMenuItem) {
        dispatchExamCommand(["type": "PREVIOUS_SECTION"], completion: nil)
    }

    @objc private func nextSectionFromMenu(_ sender: NSMenuItem) {
        dispatchExamCommand(["type": "NEXT_SECTION"], completion: nil)
    }

    @objc private func markDifficultyFromMenu(_ sender: NSMenuItem) {
        dispatchExamCommand(["type": "MARK_DIFFICULTY"], completion: nil)
    }

    @objc private func toggleFloatingTimerFromMenu(_ sender: NSMenuItem) {
        setFloatingTimerEnabled(!examState.floatingTimerEnabled, notifyEngine: true)
    }

    @objc private func showFullScreenGuideFromMenu(_ sender: NSMenuItem) {
        helpPopover?.close()
        fallbackHelpPanel?.orderOut(nil)

        let controller = FullScreenGuideViewController(
            floatingEnabled: examState.floatingTimerEnabled,
            onEnableFloating: { [weak self] in
                self?.helpPopover?.close()
                self?.fallbackHelpPanel?.orderOut(nil)
                self?.setFloatingTimerEnabled(true, notifyEngine: true)
            },
            onClose: { [weak self] in
                self?.helpPopover?.close()
                self?.fallbackHelpPanel?.orderOut(nil)
            }
        )

        if let button = item.button, button.window != nil {
            let popover = NSPopover()
            popover.behavior = .transient
            popover.animates = true
            popover.contentViewController = controller
            popover.show(relativeTo: button.bounds, of: button, preferredEdge: .minY)
            helpPopover = popover
        } else {
            let panel = NSPanel(
                contentRect: NSRect(x: 0, y: 0, width: 320, height: 196),
                styleMask: [.titled, .closable, .nonactivatingPanel],
                backing: .buffered,
                defer: false
            )
            panel.title = "全屏菜单栏说明"
            panel.isFloatingPanel = true
            panel.hidesOnDeactivate = false
            panel.level = .floating
            panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
            panel.contentViewController = controller
            panel.center()
            panel.orderFrontRegardless()
            fallbackHelpPanel = panel
        }
    }

    @objc private func openMainWindowFromMenu(_ sender: NSMenuItem) {
        showMainWindow()
    }

    @objc private func finishExamFromMenu(_ sender: NSMenuItem) {
        dispatchExamCommand(["type": "FINISH"], completion: nil)
    }

    private func togglePauseCommand(completion: ((Bool) -> Void)?) {
        let commandType: String
        if hasAuthoritativeState {
            if examState.status == "running" {
                commandType = "PAUSE"
            } else if examState.status == "paused" {
                commandType = "RESUME"
            } else {
                completion?(false)
                return
            }
        } else {
            commandType = legacyDeadline != nil ? "PAUSE" : "RESUME"
        }
        dispatchExamCommand(["type": commandType], completion: completion)
    }

    private func dispatchExamCommand(_ command: [String: Any], completion: ((Bool) -> Void)?) {
        guard let web else {
            completion?(false)
            return
        }
        guard let data = try? JSONSerialization.data(withJSONObject: command),
              let json = String(data: data, encoding: .utf8) else {
            completion?(false)
            return
        }

        let script = """
        const fn = window.__ieltsExamCommand;
        if (typeof fn !== 'function') return false;
        const next = fn(JSON.parse(cmd));
        if (next && window.webkit?.messageHandlers?.bank?.postMessage) {
          try {
            await window.webkit.messageHandlers.bank.postMessage({
              op: 'examState',
              state: {
                sessionId: next.sessionId ?? null,
                revision: next.revision ?? 0,
                subject: next.subject ?? 'reading',
                examId: next.examId ?? null,
                examTitle: next.examTitle ?? '',
                environment: next.environment ?? 'native',
                mode: next.mode ?? 'strict',
                currentSection: next.currentSection ?? 0,
                sectionCount: next.sectionCount ?? 3,
                sectionLabels: Array.isArray(next.sectionLabels) ? next.sectionLabels : [],
                currentQuestion: next.currentQuestion ?? null,
                durationMs: next.durationMs ?? 3600000,
                elapsedMs: next.elapsedMs ?? 0,
                remainingMs: next.remainingMs ?? 0,
                sectionElapsedMs: Array.isArray(next.sectionElapsedMs) ? next.sectionElapsedMs : [],
                deadline: next.deadline ?? null,
                status: next.status ?? 'idle',
                difficultyCount: Array.isArray(next.difficultyMarks) ? next.difficultyMarks.length : 0,
                interrupted: Boolean(next.interrupted),
                clockAnomaly: next.clockAnomaly ?? null,
                floatingTimerEnabled: Boolean(next.floatingTimerEnabled),
              }
            });
          } catch {}
        }
        return true;
        """
        web.callAsyncJavaScript(script, arguments: ["cmd": json], in: nil, in: .page) { result in
            MainActor.assumeIsolated {
                switch result {
                case .success(let value):
                    completion?((value as? Bool) == true)
                case .failure:
                    completion?(false)
                }
            }
        }
    }

    private func formatSeconds(_ totalSeconds: Int) -> String {
        let clamped = max(0, totalSeconds)
        return String(format: "%02d:%02d", clamped / 60, clamped % 60)
    }

    private func intValue(_ raw: Any?) -> Int? {
        if let v = raw as? Int { return v }
        if let n = raw as? NSNumber { return n.intValue }
        return nil
    }

    private func doubleValue(_ raw: Any?) -> Double? {
        if let v = raw as? Double { return v }
        if let n = raw as? NSNumber { return n.doubleValue }
        return nil
    }

    private func arrayDoubleValues(_ raw: Any?) -> [Double] {
        guard let list = raw as? [Any] else { return [] }
        return list.map { doubleValue($0) ?? 0 }
    }
}
