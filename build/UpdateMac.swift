import AppKit
import Darwin

// A same-user helper, launched only by the installed application. It outlives
// Electron so no running code has to read resources from a swapped bundle.
private let appID = "com.xxarty.qinghe"
private let files = FileManager.default

private func inode(_ url: URL) -> UInt64? {
    guard let attributes = try? files.attributesOfItem(atPath: url.path),
          attributes[.type] as? FileAttributeType == .typeDirectory else { return nil }
    return (attributes[.systemFileNumber] as? NSNumber)?.uint64Value
}

private func passes(_ binary: String, _ arguments: [String]) -> Bool {
    let check = Process()
    check.executableURL = URL(fileURLWithPath: binary)
    check.arguments = arguments
    check.standardOutput = FileHandle.nullDevice
    check.standardError = FileHandle.nullDevice
    do { try check.run() } catch { return false }
    check.waitUntilExit()
    return check.terminationStatus == 0
}

@MainActor private func openBundle(_ url: URL) -> Bool {
    let config = NSWorkspace.OpenConfiguration()
    config.createsNewApplicationInstance = true
    var finished = false
    var launched: NSRunningApplication?
    NSWorkspace.shared.openApplication(at: url, configuration: config) { app, _ in
        DispatchQueue.main.async {
            launched = app
            finished = true
        }
    }
    let until = Date().addingTimeInterval(45)
    while !finished && Date() < until {
        RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    }
    guard let app = launched, app.bundleIdentifier == appID else { return false }
    RunLoop.main.run(until: Date().addingTimeInterval(3))
    return !app.isTerminated
}

@MainActor private func alert(_ text: String) {
    NSApplication.shared.activate(ignoringOtherApps: true)
    let alert = NSAlert()
    alert.messageText = "青禾更新未完成"
    alert.informativeText = text
    alert.runModal()
}

@MainActor private func update() {
    let args = CommandLine.arguments
    guard args.count == 5, geteuid() != 0, geteuid() == getuid() else { return }
    let current = URL(fileURLWithPath: args[1]).resolvingSymlinksInPath()
    let next = URL(fileURLWithPath: args[2]).resolvingSymlinksInPath()
    let parentID = getppid()
    let team = args[3], version = args[4]
    guard let parent = NSRunningApplication(processIdentifier: parentID),
          parent.bundleIdentifier == appID, parent.bundleURL?.resolvingSymlinksInPath().path == current.path,
          current.path == args[1], next.path == args[2],
          args[0] == current.appendingPathComponent("Contents/Resources/QingheUpdate").path,
          team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil,
          next.deletingLastPathComponent().lastPathComponent.hasPrefix("青禾-更新-"),
          let oldID = inode(current), let newID = inode(next), oldID != newID else { return }

    // The app must receive this acknowledgement before it will quit.
    FileHandle.standardOutput.write(Data("ready\n".utf8))
    let deadline = Date().addingTimeInterval(60)
    while getppid() == parentID && Date() < deadline { Thread.sleep(forTimeInterval: 0.2) }
    guard getppid() != parentID else { return }

    let requirement = "anchor apple generic and identifier \"\(appID)\" and certificate leaf[subject.OU] = \"\(team)\""
        + " and certificate leaf[field.1.2.840.113635.100.6.1.13] exists"
    guard Bundle(url: next)?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String == version,
          passes("/usr/bin/codesign", ["--verify", "--strict", "-R=" + requirement, next.path]),
          passes("/usr/bin/codesign", ["--verify", "--strict", "--deep", next.path]),
          passes("/usr/sbin/spctl", ["--assess", "--type", "execute", next.path]),
          inode(current) == oldID, inode(next) == newID,
          renamex_np(current.path, next.path, UInt32(RENAME_SWAP)) == 0 else {
        if inode(current) == oldID { _ = openBundle(current) }
        alert("系统未能验证或替换新版，原版已保留。请检查安装目录和系统安全提示。")
        return
    }
    // The previous copy remains in the private staging folder. Never remove
    // an application at either path or overwrite a subsequent Finder change.
    if openBundle(current) { return }
    guard inode(current) == newID, inode(next) == oldID,
          renamex_np(current.path, next.path, UInt32(RENAME_SWAP)) == 0 else {
        NSWorkspace.shared.activateFileViewerSelecting([current, next])
        alert("新版未能启动，安装目录已变化。请在访达中确认原版所在位置。")
        return
    }
    _ = openBundle(current)
    alert("新版未能启动，已恢复原版。")
}

@main
private struct QingheUpdate {
    @MainActor static func main() { update() }
}
