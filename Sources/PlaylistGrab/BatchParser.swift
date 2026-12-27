import Foundation

struct SourceGroup: Identifiable {
    let id = UUID()
    let sourceURL: String
    var title: String
    var folderName: String
    let isPlaylist: Bool
    var entries: [VideoEntry]
    var isExpanded: Bool = false
    var error: String? = nil

    var selectedCount: Int { entries.filter { $0.isSelected }.count }
    var downloadedCount: Int { entries.filter { $0.isDownloaded }.count }
    var missingCount: Int { entries.filter { !$0.isDownloaded }.count }
}

struct ParsedLinkItem {
    let url: String
    let suggestedFolder: String?
}

enum BatchURLParser {
    /// Parses comma-separated, semicolon-separated, or newline-separated URLs from text input.
    static func parseText(_ text: String) -> [ParsedLinkItem] {
        let separators = CharacterSet(charactersIn: ",;\n\r")
        let rawTokens = text.components(separatedBy: separators)
        var seen = Set<String>()
        var results: [ParsedLinkItem] = []

        for token in rawTokens {
            let cleaned = token
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
            guard isValidHTTPURL(cleaned) else { continue }
            if seen.insert(cleaned).inserted {
                results.append(ParsedLinkItem(url: cleaned, suggestedFolder: nil))
            }
        }
        return results
    }

    /// Parses URLs from a CSV or TXT file. Supports single-column lists and multi-column CSVs with headers.
    static func parseCSV(at fileURL: URL) throws -> [ParsedLinkItem] {
        let content = try String(contentsOf: fileURL, encoding: .utf8)
        let lines = content.components(separatedBy: .newlines)
        guard !lines.isEmpty else { return [] }

        var seen = Set<String>()
        var results: [ParsedLinkItem] = []
        var folderColIndex: Int? = nil

        for (lineIdx, rawLine) in lines.enumerated() {
            let trimmedLine = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmedLine.isEmpty else { continue }

            let columns = splitCSVRow(trimmedLine)

            // Detect header row on first non-empty line if it contains no URL
            if lineIdx == 0 && !columns.contains(where: { isValidHTTPURL($0) }) {
                for (colIdx, col) in columns.enumerated() {
                    let lower = col.lowercased()
                    if lower == "folder" || lower == "subfolder" || lower == "playlist_name" || lower == "name" {
                        folderColIndex = colIdx
                    }
                }
                continue
            }

            // Find every URL in this row (handles both 1-URL-per-row and comma-separated URLs)
            let urlsInRow = columns.filter { isValidHTTPURL($0) }
            guard !urlsInRow.isEmpty else { continue }

            var suggestedFolder: String? = nil
            if let fIdx = folderColIndex, fIdx < columns.count {
                let candidate = columns[fIdx].trimmingCharacters(in: .whitespacesAndNewlines)
                if !candidate.isEmpty && !isValidHTTPURL(candidate) {
                    suggestedFolder = candidate
                }
            }

            for url in urlsInRow {
                if seen.insert(url).inserted {
                    results.append(ParsedLinkItem(url: url, suggestedFolder: urlsInRow.count == 1 ? suggestedFolder : nil))
                }
            }
        }

        return results
    }

    private static func isValidHTTPURL(_ str: String) -> Bool {
        let s = str.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: s),
              let scheme = url.scheme?.lowercased(),
              (scheme == "http" || scheme == "https"),
              url.host != nil else {
            return false
        }
        return true
    }

    private static func splitCSVRow(_ line: String) -> [String] {
        var result: [String] = []
        var current = ""
        var inQuotes = false

        for char in line {
            if char == "\"" {
                inQuotes.toggle()
            } else if char == "," && !inQuotes {
                result.append(current.trimmingCharacters(in: .whitespacesAndNewlines))
                current = ""
            } else {
                current.append(char)
            }
        }
        result.append(current.trimmingCharacters(in: .whitespacesAndNewlines))
        return result
    }
}
