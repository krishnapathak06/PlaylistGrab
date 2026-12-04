import Foundation
import AppKit
import UniformTypeIdentifiers

enum CookieSourceType: String, CaseIterable, Identifiable {
    case none = "None"
    case browser = "Browser"
    case file = "File"
    case manual = "Text"

    var id: String { rawValue }

    var label: String {
        switch self {
        case .none: return "Disabled (Anonymous)"
        case .browser: return "Use Browser Cookies (Recommended)"
        case .file: return "Import cookies.txt File"
        case .manual: return "Paste Raw Cookies"
        }
    }

    var iconName: String {
        switch self {
        case .none: return "slash.circle"
        case .browser: return "globe"
        case .file: return "doc.text"
        case .manual: return "text.badge.plus"
        }
    }
}

enum SupportedBrowser: String, CaseIterable, Identifiable {
    case chrome = "chrome"
    case safari = "safari"
    case firefox = "firefox"
    case brave = "brave"
    case edge = "edge"
    case arc = "arc"
    case opera = "opera"
    case vivaldi = "vivaldi"

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .chrome: return "Google Chrome"
        case .safari: return "Safari"
        case .firefox: return "Firefox"
        case .brave: return "Brave"
        case .edge: return "Microsoft Edge"
        case .arc: return "Arc"
        case .opera: return "Opera"
        case .vivaldi: return "Vivaldi"
        }
    }
}

enum CookieManager {
    static var savedManualCookieURL: URL {
        ToolPaths.appSupportDir.appendingPathComponent("cookies.txt")
    }

    /// Builds yt-dlp arguments for cookies based on user preferences.
    static func buildArguments() -> [String] {
        let defaults = UserDefaults.standard
        let sourceRaw = defaults.string(forKey: "cookieSource") ?? CookieSourceType.browser.rawValue
        guard let source = CookieSourceType(rawValue: sourceRaw) else { return [] }

        switch source {
        case .none:
            return []

        case .browser:
            let browser = defaults.string(forKey: "cookieBrowser") ?? SupportedBrowser.chrome.rawValue
            return ["--cookies-from-browser", browser]

        case .file:
            let path = defaults.string(forKey: "cookieFilePath") ?? ""
            if !path.isEmpty && FileManager.default.fileExists(atPath: path) {
                return ["--cookies", path]
            }
            return []

        case .manual:
            let text = defaults.string(forKey: "cookieManualText") ?? ""
            guard !text.trimmed.isEmpty else { return [] }
            let fileURL = savedManualCookieURL
            try? FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? text.write(to: fileURL, atomically: true, encoding: .utf8)
            return ["--cookies", fileURL.path]
        }
    }

    static var currentStatusSummary: String {
        let defaults = UserDefaults.standard
        let sourceRaw = defaults.string(forKey: "cookieSource") ?? CookieSourceType.browser.rawValue
        guard let source = CookieSourceType(rawValue: sourceRaw) else { return "Disabled" }

        switch source {
        case .none:
            return "Cookies Off"
        case .browser:
            let browser = defaults.string(forKey: "cookieBrowser") ?? SupportedBrowser.chrome.rawValue
            let name = SupportedBrowser(rawValue: browser)?.displayName ?? browser
            return "\(name) Cookies"
        case .file:
            let path = defaults.string(forKey: "cookieFilePath") ?? ""
            if !path.isEmpty && FileManager.default.fileExists(atPath: path) {
                return (path as NSString).lastPathComponent
            }
            return "File Not Selected"
        case .manual:
            let text = defaults.string(forKey: "cookieManualText") ?? ""
            return text.trimmed.isEmpty ? "No Cookies Pasted" : "Custom Cookies"
        }
    }

    static var isConfiguredAndActive: Bool {
        let defaults = UserDefaults.standard
        let sourceRaw = defaults.string(forKey: "cookieSource") ?? CookieSourceType.browser.rawValue
        guard let source = CookieSourceType(rawValue: sourceRaw) else { return false }

        switch source {
        case .none:
            return false
        case .browser:
            return true
        case .file:
            let path = defaults.string(forKey: "cookieFilePath") ?? ""
            return !path.isEmpty && FileManager.default.fileExists(atPath: path)
        case .manual:
            let text = defaults.string(forKey: "cookieManualText") ?? ""
            return !text.trimmed.isEmpty
        }
    }

    static func isBotOrAuthError(_ text: String) -> Bool {
        let lower = text.lowercased()
        return lower.contains("sign in to confirm you’re not a bot") ||
               lower.contains("sign in to confirm you're not a bot") ||
               lower.contains("--cookies-from-browser") ||
               lower.contains("--cookies") ||
               lower.contains("bot detection") ||
               lower.contains("confirm you're not a bot") ||
               lower.contains("confirm your age")
    }

    static func openSettings() {
        NSApp.sendAction(Selector(("showSettingsWindow:")), to: nil, from: nil)
        NSApp.activate(ignoringOtherApps: true)
    }
}

// MARK: - Native Dialog Pickers

enum FolderPicker {
    static func choose(startingAt path: String) -> String? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Choose"
        panel.directoryURL = URL(fileURLWithPath: path, isDirectory: true)
        return panel.runModal() == .OK ? panel.url?.path : nil
    }
}

struct GoogleDriveAccount: Identifiable, Hashable {
    let email: String
    let rootURL: URL
    let myDriveURL: URL?

    var id: String { rootURL.path }

    var preferredStartURL: URL {
        myDriveURL ?? rootURL
    }
}

enum GoogleDriveHelper {
    static var cloudStorageURL: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library", isDirectory: true)
            .appendingPathComponent("CloudStorage", isDirectory: true)
    }

    static func detectAccounts() -> [GoogleDriveAccount] {
        let fm = FileManager.default
        guard let items = try? fm.contentsOfDirectory(
            at: cloudStorageURL,
            includingPropertiesForKeys: [.isDirectoryKey],
            options: [.skipsHiddenFiles]
        ) else {
            return []
        }

        return items.compactMap { url in
            let name = url.lastPathComponent
            guard name.hasPrefix("GoogleDrive-") else { return nil }
            let email = String(name.dropFirst("GoogleDrive-".count))
            let myDrive = url.appendingPathComponent("My Drive", isDirectory: true)
            let hasMyDrive = fm.fileExists(atPath: myDrive.path)
            return GoogleDriveAccount(
                email: email.isEmpty ? name : email,
                rootURL: url,
                myDriveURL: hasMyDrive ? myDrive : nil
            )
        }
        .sorted { $0.email.localizedCaseInsensitiveCompare($1.email) == .orderedAscending }
    }

    static func defaultPickerStartPath(currentPath: String) -> String {
        let trimmed = currentPath.trimmed
        if !trimmed.isEmpty && FileManager.default.fileExists(atPath: trimmed) {
            return trimmed
        }
        if let first = detectAccounts().first {
            return first.preferredStartURL.path
        }
        if FileManager.default.fileExists(atPath: cloudStorageURL.path) {
            return cloudStorageURL.path
        }
        return AppDefaults.downloadFolder
    }

    static func friendlyDisplayPath(_ path: String) -> String {
        let cloudPrefix = cloudStorageURL.path + "/"
        if path.hasPrefix(cloudPrefix) {
            let rel = String(path.dropFirst(cloudPrefix.count))
            return rel.replacingOccurrences(of: "GoogleDrive-", with: "Drive: ")
        }
        return (path as NSString).abbreviatingWithTildeInPath
    }

    static func isCloudStoragePath(_ path: String) -> Bool {
        path.hasPrefix(cloudStorageURL.path + "/")
    }

    enum EvictionResult {
        case evicted
        case notCloudItem
        case timedOut
        case failed(String)
    }

    /// Waits for macOS FileProvider (Google Drive) to finish uploading `fileURL`, then evicts its local copy to 0 KB.
    static func waitForUploadAndEvict(fileURL: URL) async -> EvictionResult {
        guard isCloudStoragePath(fileURL.path),
              FileManager.default.fileExists(atPath: fileURL.path) else {
            return .notCloudItem
        }

        let keys: Set<URLResourceKey> = [
            .isUbiquitousItemKey,
            .ubiquitousItemIsUploadedKey,
            .ubiquitousItemIsUploadingKey
        ]

        var nonUbiquitousPolls = 0
        // Poll up to 30 minutes (900 * 2s) for large videos to finish uploading.
        for _ in 0..<900 {
            if Task.isCancelled { return .failed("Cancelled") }

            var url = URL(fileURLWithPath: fileURL.path)
            url.removeAllCachedResourceValues()

            if let values = try? url.resourceValues(forKeys: keys) {
                let isUbiquitous = values.isUbiquitousItem ?? false
                if !isUbiquitous {
                    nonUbiquitousPolls += 1
                    if nonUbiquitousPolls > 10 {
                        return .notCloudItem
                    }
                } else {
                    let isUploaded = values.ubiquitousItemIsUploaded ?? false
                    let isUploading = values.ubiquitousItemIsUploading ?? false
                    if isUploaded && !isUploading {
                        do {
                            try FileManager.default.evictUbiquitousItem(at: url)
                            evictMatchingSubtitles(near: url)
                            return .evicted
                        } catch {
                            return .failed(error.localizedDescription)
                        }
                    }
                }
            }

            try? await Task.sleep(nanoseconds: 2_000_000_000)
        }

        return .timedOut
    }

    private static func evictMatchingSubtitles(near videoURL: URL) {
        let dir = videoURL.deletingLastPathComponent()
        let base = videoURL.deletingPathExtension().lastPathComponent
        guard let items = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { return }
        for item in items {
            let ext = item.pathExtension.lowercased()
            guard ext == "srt" || ext == "vtt" else { continue }
            let name = item.deletingPathExtension().lastPathComponent
            if name == base || name.hasPrefix(base + ".") {
                var subURL = URL(fileURLWithPath: item.path)
                subURL.removeAllCachedResourceValues()
                if let vals = try? subURL.resourceValues(forKeys: [.ubiquitousItemIsUploadedKey, .ubiquitousItemIsUploadingKey]),
                   vals.ubiquitousItemIsUploaded == true,
                   vals.ubiquitousItemIsUploading != true {
                    try? FileManager.default.evictUbiquitousItem(at: subURL)
                }
            }
        }
    }
}

enum FilePicker {
    static func chooseFile(allowedExtensions: [String], startingAt path: String? = nil) -> String? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.canCreateDirectories = false
        panel.allowsMultipleSelection = false
        panel.prompt = "Select"
        panel.allowedContentTypes = allowedExtensions.compactMap { UTType(filenameExtension: $0) }
        if let path = path, !path.isEmpty {
            panel.directoryURL = URL(fileURLWithPath: path).deletingLastPathComponent()
        }
        return panel.runModal() == .OK ? panel.url?.path : nil
    }
}
