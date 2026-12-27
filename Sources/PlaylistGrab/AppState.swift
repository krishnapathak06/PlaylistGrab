import Foundation
import AppKit

enum SidebarSection: Hashable {
    case new
    case downloads
}

@MainActor
final class AppState: ObservableObject {
    @Published var section: SidebarSection? = .new

    // Settings presentation
    @Published var showSettings = false
    @Published var settingsTab: SettingsTab = .cookies

    func openSettings(tab: SettingsTab = .general) {
        settingsTab = tab
        showSettings = true
    }

    // New download
    @Published var urlText = ""
    @Published var mode: MediaMode = .video
    @Published var videoQuality: VideoQuality = {
        let raw = UserDefaults.standard.string(forKey: "videoQuality") ?? VideoQuality.q1080p.rawValue
        return VideoQuality(rawValue: raw) ?? .q1080p
    }() {
        didSet {
            UserDefaults.standard.set(videoQuality.rawValue, forKey: "videoQuality")
        }
    }
    @Published var audioQuality: AudioQuality = {
        let raw = UserDefaults.standard.string(forKey: "audioQuality") ?? AudioQuality.best.rawValue
        return AudioQuality(rawValue: raw) ?? .best
    }() {
        didSet {
            UserDefaults.standard.set(audioQuality.rawValue, forKey: "audioQuality")
        }
    }
    @Published var entries: [VideoEntry] = []
    @Published var groups: [SourceGroup] = []
    @Published var sourceTitle = ""
    @Published var customPlaylistFolder = ""
    @Published var sourceIsPlaylist = false
    @Published var hasSource = false
    @Published var isFetching = false
    @Published var fetchProgressText = ""
    @Published var fetchError: String?

    var isBatchMode: Bool { !groups.isEmpty }

    // Queue
    @Published var jobs: [DownloadJob] = []
    @Published var activeCount = 0
    /// Bumped whenever a job changes state, so views that depend on job states refresh.
    @Published var revision = 0

    private var sourceTotal = 0
    private(set) var lastClickedIndex: Int?

    var selectedCount: Int {
        isBatchMode
            ? groups.reduce(0) { $0 + $1.selectedCount }
            : entries.filter { $0.isSelected }.count
    }
    var totalEntriesCount: Int {
        isBatchMode
            ? groups.reduce(0) { $0 + $1.entries.count }
            : entries.count
    }
    var hasFinishedJobs: Bool { jobs.contains { $0.isFinished } }
    var failedCount: Int { jobs.filter { $0.state == .failed }.count }
    var hasFailedJobs: Bool { failedCount > 0 }
    var downloadedEntriesCount: Int {
        isBatchMode
            ? groups.reduce(0) { $0 + $1.downloadedCount }
            : entries.filter { $0.isDownloaded }.count
    }
    var missingEntriesCount: Int {
        isBatchMode
            ? groups.reduce(0) { $0 + $1.missingCount }
            : entries.filter { !$0.isDownloaded }.count
    }

    // MARK: - Fetching

    func fetch() {
        let raw = urlText.trimmed
        guard !raw.isEmpty, !isFetching else { return }

        let parsed = BatchURLParser.parseText(raw)
        if parsed.isEmpty {
            fetchError = "That doesn’t look like a link. Paste one or more links starting with https:// (comma or newline separated)."
            return
        }

        if parsed.count == 1 {
            fetchSingle(parsed[0].url)
        } else {
            fetchBatch(parsed)
        }
    }

    private func fetchSingle(_ link: String) {
        isFetching = true
        fetchProgressText = ""
        fetchError = nil
        hasSource = false
        entries = []
        groups = []
        lastClickedIndex = nil

        Task {
            do {
                let source = try await Fetcher.fetch(link)
                sourceTitle = source.title
                customPlaylistFolder = source.isPlaylist ? Fmt.safeName(source.title, fallback: "Playlist") : ""
                sourceIsPlaylist = source.isPlaylist
                sourceTotal = source.entries.count
                entries = source.entries
                hasSource = true
                checkExistingDownloads()
            } catch {
                fetchError = error.localizedDescription
            }
            isFetching = false
        }
    }

    func fetchBatch(_ items: [ParsedLinkItem]) {
        guard !items.isEmpty, !isFetching else { return }
        if items.count == 1, items[0].suggestedFolder == nil {
            urlText = items[0].url
            fetchSingle(items[0].url)
            return
        }

        isFetching = true
        fetchError = nil
        hasSource = false
        entries = []
        groups = []
        lastClickedIndex = nil
        fetchProgressText = "Inspecting 0 of \(items.count) links…"

        Task {
            let total = items.count
            var results = Array<SourceGroup?>(repeating: nil, count: total)
            var completed = 0
            let maxConcurrent = 4

            await withTaskGroup(of: (Int, SourceGroup).self) { taskGroup in
                var nextIndex = 0

                func enqueueNext() {
                    guard nextIndex < total else { return }
                    let idx = nextIndex
                    let item = items[idx]
                    nextIndex += 1
                    taskGroup.addTask {
                        do {
                            let source = try await Fetcher.fetch(item.url)
                            let folder = item.suggestedFolder.map { Fmt.safeName($0, fallback: "Playlist") }
                                ?? (source.isPlaylist ? Fmt.safeName(source.title, fallback: "Playlist") : "")
                            return (idx, SourceGroup(
                                sourceURL: item.url,
                                title: source.title,
                                folderName: folder,
                                isPlaylist: source.isPlaylist,
                                entries: source.entries,
                                isExpanded: total <= 3,
                                error: nil
                            ))
                        } catch {
                            return (idx, SourceGroup(
                                sourceURL: item.url,
                                title: item.url,
                                folderName: "",
                                isPlaylist: false,
                                entries: [],
                                isExpanded: false,
                                error: error.localizedDescription
                            ))
                        }
                    }
                }

                for _ in 0..<min(maxConcurrent, total) {
                    enqueueNext()
                }

                for await (idx, group) in taskGroup {
                    results[idx] = group
                    completed += 1
                    fetchProgressText = "Inspecting \(completed) of \(total) links…"
                    enqueueNext()
                }
            }

            groups = results.compactMap { $0 }
            hasSource = !groups.isEmpty
            if groups.allSatisfy({ $0.error != nil }) {
                fetchError = groups.first?.error ?? "Unable to read any of the provided links."
                hasSource = false
            } else {
                checkExistingDownloads()
            }
            fetchProgressText = ""
            isFetching = false
        }
    }

    func setAllSelected(_ selected: Bool) {
        if isBatchMode {
            for gIdx in groups.indices {
                for eIdx in groups[gIdx].entries.indices {
                    groups[gIdx].entries[eIdx].isSelected = selected
                }
            }
        } else {
            for i in entries.indices {
                entries[i].isSelected = selected
            }
        }
    }

    func selectMissingOnly() {
        if isBatchMode {
            for gIdx in groups.indices {
                for eIdx in groups[gIdx].entries.indices {
                    groups[gIdx].entries[eIdx].isSelected = !groups[gIdx].entries[eIdx].isDownloaded
                }
            }
        } else {
            for i in entries.indices {
                entries[i].isSelected = !entries[i].isDownloaded
            }
        }
    }

    func setGroupSelected(_ groupIndex: Int, selected: Bool) {
        guard groups.indices.contains(groupIndex) else { return }
        for eIdx in groups[groupIndex].entries.indices {
            groups[groupIndex].entries[eIdx].isSelected = selected
        }
    }

    func setAllGroupsExpanded(_ expanded: Bool) {
        for gIdx in groups.indices {
            groups[gIdx].isExpanded = expanded
        }
    }

    func selectRangeOnly(_ indices: Set<Int>) {
        for i in entries.indices {
            entries[i].isSelected = indices.contains(entries[i].index)
        }
    }

    func addRangeToSelection(_ indices: Set<Int>) {
        for i in entries.indices {
            if indices.contains(entries[i].index) {
                entries[i].isSelected = true
            }
        }
    }

    func removeRangeFromSelection(_ indices: Set<Int>) {
        for i in entries.indices {
            if indices.contains(entries[i].index) {
                entries[i].isSelected = false
            }
        }
    }

    func invertSelection() {
        for i in entries.indices {
            entries[i].isSelected.toggle()
        }
    }

    func toggleEntrySelection(at index: Int, shiftHeld: Bool) {
        guard index >= 0 && index < entries.count else { return }
        if shiftHeld, let last = lastClickedIndex, last >= 0 && last < entries.count {
            let targetState = entries[last].isSelected
            let range = min(last, index)...max(last, index)
            for i in range {
                entries[i].isSelected = targetState
            }
        } else {
            entries[index].isSelected.toggle()
            lastClickedIndex = index
        }
    }

    var activeBaseFolder: String {
        let defaults = UserDefaults.standard
        if defaults.bool(forKey: "saveToGoogleDrive"),
           let gdrive = defaults.string(forKey: "googleDriveFolder")?.trimmed,
           !gdrive.isEmpty {
            return gdrive
        }
        return defaults.string(forKey: "downloadFolder") ?? AppDefaults.downloadFolder
    }

    /// Resolves the final destination folder, handling cases where the user directly selected the playlist folder.
    func resolvedDestination(forFolder folder: String? = nil) -> URL {
        let basePath = folder ?? activeBaseFolder
        let baseURL = URL(fileURLWithPath: basePath, isDirectory: true)
        guard sourceIsPlaylist else { return baseURL }
        let rawFolder = customPlaylistFolder.trimmed.isEmpty ? sourceTitle : customPlaylistFolder
        guard !rawFolder.isEmpty else { return baseURL }
        let playlistFolderName = Fmt.safeName(rawFolder, fallback: "Playlist")
        if baseURL.lastPathComponent.caseInsensitiveCompare(playlistFolderName) == .orderedSame {
            return baseURL
        }
        return baseURL.appendingPathComponent(playlistFolderName, isDirectory: true)
    }

    /// Checks the destination directory for previously downloaded videos.
    func checkExistingDownloads(in folder: String? = nil) {
        guard hasSource else { return }
        let validExtensions: Set<String> = mode == .subtitles
            ? ["srt", "vtt", "ass", "lrc"]
            : ["mp4", "mkv", "webm", "mp3", "m4a", "opus", "flac", "wav", "aac", "mov"]

        if isBatchMode {
            let basePath = folder ?? activeBaseFolder
            let baseURL = URL(fileURLWithPath: basePath, isDirectory: true)
            for gIdx in groups.indices {
                guard !groups[gIdx].entries.isEmpty else { continue }
                let dest: URL
                if groups[gIdx].isPlaylist {
                    let rawFolder = groups[gIdx].folderName.trimmed.isEmpty ? groups[gIdx].title : groups[gIdx].folderName
                    let safeFolder = Fmt.safeName(rawFolder, fallback: "Playlist")
                    dest = baseURL.lastPathComponent.caseInsensitiveCompare(safeFolder) == .orderedSame
                        ? baseURL
                        : baseURL.appendingPathComponent(safeFolder, isDirectory: true)
                } else {
                    dest = baseURL
                }

                let mediaFiles = Self.mediaFilesInDirectory(dest, validExtensions: validExtensions)
                let width = max(2, String(groups[gIdx].entries.count).count)
                for eIdx in groups[gIdx].entries.indices {
                    let entry = groups[gIdx].entries[eIdx]
                    let exists = FileChecker.isDownloaded(
                        entry: entry,
                        files: mediaFiles,
                        isPlaylist: groups[gIdx].isPlaylist,
                        padWidth: width
                    )
                    groups[gIdx].entries[eIdx].isDownloaded = exists
                    if exists {
                        groups[gIdx].entries[eIdx].isSelected = false
                    }
                }
            }
            return
        }

        guard !entries.isEmpty else { return }
        let dest = resolvedDestination(forFolder: folder)
        let mediaFiles = Self.mediaFilesInDirectory(dest, validExtensions: validExtensions)

        let width = max(2, String(sourceTotal).count)
        for i in entries.indices {
            let entry = entries[i]
            let exists = FileChecker.isDownloaded(entry: entry, files: mediaFiles, isPlaylist: sourceIsPlaylist, padWidth: width)
            entries[i].isDownloaded = exists
            if exists {
                entries[i].isSelected = false
            }
        }
    }

    private static func mediaFilesInDirectory(_ dest: URL, validExtensions: Set<String>) -> [String] {
        guard FileManager.default.fileExists(atPath: dest.path) else { return [] }
        let files = (try? FileManager.default.contentsOfDirectory(atPath: dest.path)) ?? []
        return files.filter { file in
            guard !file.hasPrefix(".") else { return false }
            guard !file.hasSuffix(".part") && !file.hasSuffix(".ytdl") && !file.hasSuffix(".temp") else { return false }
            let ext = (file as NSString).pathExtension.lowercased()
            return validExtensions.contains(ext)
        }
    }

    // MARK: - Queue

    func downloadSelected() {
        let defaults = UserDefaults.standard
        let baseURL = URL(fileURLWithPath: activeBaseFolder, isDirectory: true)
        let wantsSubtitles = (mode == .subtitles) || (mode == .video && defaults.bool(forKey: "subsEnabled"))
        let language = defaults.string(forKey: "subLang") ?? "en"
        let preference = VideoFormatPreference(rawValue: defaults.string(forKey: "videoFormat") ?? "") ?? .compatibleMP4

        if isBatchMode {
            var addedAny = false
            for group in groups {
                let chosen = group.entries.filter { $0.isSelected }
                guard !chosen.isEmpty else { continue }

                let directory: URL
                if group.isPlaylist {
                    let rawFolder = group.folderName.trimmed.isEmpty ? group.title : group.folderName
                    let safeFolder = Fmt.safeName(rawFolder, fallback: "Playlist")
                    directory = baseURL.lastPathComponent.caseInsensitiveCompare(safeFolder) == .orderedSame
                        ? baseURL
                        : baseURL.appendingPathComponent(safeFolder, isDirectory: true)
                } else {
                    directory = baseURL
                }

                let width = max(2, String(group.entries.count).count)
                for entry in chosen {
                    let prefix = group.isPlaylist ? "\(Fmt.zeroPad(entry.index, width: width)) - " : ""
                    jobs.append(DownloadJob(
                        entry: entry,
                        mode: mode,
                        directory: directory,
                        filePrefix: prefix,
                        subtitleLanguage: wantsSubtitles ? language : nil,
                        formatPreference: preference,
                        videoQuality: videoQuality,
                        audioQuality: audioQuality))
                    addedAny = true
                }
            }
            guard addedAny else { return }
            section = .downloads
            pump()
            return
        }

        let chosen = entries.filter { $0.isSelected }
        guard !chosen.isEmpty else { return }

        let directory = resolvedDestination(forFolder: activeBaseFolder)
        let width = max(2, String(sourceTotal).count)

        for entry in chosen {
            let prefix = sourceIsPlaylist ? "\(Fmt.zeroPad(entry.index, width: width)) - " : ""
            jobs.append(DownloadJob(
                entry: entry,
                mode: mode,
                directory: directory,
                filePrefix: prefix,
                subtitleLanguage: wantsSubtitles ? language : nil,
                formatPreference: preference,
                videoQuality: videoQuality,
                audioQuality: audioQuality))
        }

        section = .downloads
        pump()
    }

    /// Starts queued jobs until the parallel limit is reached.
    func pump() {
        let limit = max(1, UserDefaults.standard.integer(forKey: "maxParallel"))
        var running = jobs.filter { $0.isActive }.count
        for job in jobs where job.state == .queued {
            if running >= limit { break }
            start(job)
            running += 1
        }
        refreshCounts()
    }

    private func start(_ job: DownloadJob) {
        job.prepareForRun()
        Task { [weak self] in
            await job.execute()
            self?.pump()
        }
    }

    func cancel(_ job: DownloadJob) {
        job.requestCancel()
        refreshCounts()
    }

    func retry(_ job: DownloadJob) {
        job.resetForRetry()
        pump()
    }

    func retryAllFailed() {
        for job in jobs where job.state == .failed {
            job.resetForRetry()
        }
        pump()
    }

    func clearFinished() {
        jobs.removeAll { $0.isFinished }
        refreshCounts()
    }

    private func refreshCounts() {
        activeCount = jobs.filter { !$0.isFinished }.count
        revision &+= 1
    }
}
