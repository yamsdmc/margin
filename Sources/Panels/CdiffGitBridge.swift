import Foundation
import WebKit

/// Pont git du visualiseur de diff façon JetBrains (« cdiff », ouvert par `cmux jdiff`).
///
/// La page appelle `window.webkit.messageHandlers.cdiffGit.postMessage({ method, params })`
/// et reçoit `{ ok, result | error }`. Seule la page principale d'une session
/// `cmux-diff-viewer` enregistrée est acceptée (même contrôle que `DiffSidecarBridge`),
/// et tous les chemins de fichiers doivent rester dans le dépôt demandé.
@MainActor
final class CdiffGitBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "cdiffGit"
    static let shared = CdiffGitBridge()

    private static var handlerInstalledKey: UInt8 = 0

    static func installIfNeeded(on userContentController: WKUserContentController) {
        guard objc_getAssociatedObject(userContentController, &handlerInstalledKey) == nil else {
            return
        }
        userContentController.addScriptMessageHandler(shared, contentWorld: .page, name: handlerName)
        objc_setAssociatedObject(
            userContentController,
            &handlerInstalledKey,
            NSNumber(value: true),
            .OBJC_ASSOCIATION_RETAIN_NONATOMIC
        )
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping (Any?, String?) -> Void
    ) {
        guard DiffSidecarBridge.isTrustedSidecarFrame(message.frameInfo),
              let body = message.body as? [String: Any],
              let method = body["method"] as? String,
              let params = body["params"] as? [String: Any] else {
            replyHandler(["ok": false, "error": "Requête cdiff refusée"], nil)
            return
        }
        if method == "sendPrompt" {
            replyHandler(Self.sendPrompt(params: params), nil)
            return
        }
        let request = CdiffGitRequest(method: method, params: params.compactMapValues { $0 as? String })
        Task.detached(priority: .userInitiated) {
            let reply: [String: Any]
            do {
                reply = ["ok": true, "result": try CdiffGit.handle(request)]
            } catch {
                reply = ["ok": false, "error": "\(error)"]
            }
            let payload = CdiffReplyBox(reply)
            await MainActor.run { replyHandler(payload.value, nil) }
        }
    }
}

extension CdiffGitBridge {
    /// Colle le prompt de revue dans le terminal d'où le diff a été ouvert
    /// (collage « bracketed paste » : rien n'est validé, l'utilisateur relit puis Entrée).
    /// À défaut, un terminal de l'espace de travail actif.
    fileprivate static func sendPrompt(params: [String: Any]) -> [String: Any] {
        guard let text = params["text"] as? String, !text.isEmpty else {
            return ["ok": false, "error": "Prompt vide"]
        }
        guard let app = AppDelegate.shared else {
            return ["ok": false, "error": "cmux indisponible"]
        }
        var target: (workspace: Workspace, panel: TerminalPanel)?
        if let raw = params["terminal"] as? String, let id = UUID(uuidString: raw),
           let workspace = app.workspaceContainingPanel(panelId: id)?.workspace,
           let panel = workspace.terminalPanel(for: id) {
            target = (workspace, panel)
        }
        if target == nil, let workspace = app.tabManager?.selectedWorkspace,
           let panel = workspace.panels.values.compactMap({ $0 as? TerminalPanel }).first {
            target = (workspace, panel)
        }
        guard let target else {
            return ["ok": false, "error": "Aucun terminal où envoyer le prompt"]
        }
        guard target.panel.sendText(text) else {
            return ["ok": false, "error": "Le terminal a refusé le texte"]
        }
        target.workspace.focusPanel(target.panel.id)
        return ["ok": true, "result": ["terminal": target.panel.id.uuidString]]
    }
}

struct CdiffGitRequest: Sendable {
    let method: String
    let params: [String: String]
}

private final class CdiffReplyBox: @unchecked Sendable {
    let value: [String: Any]
    init(_ value: [String: Any]) { self.value = value }
}

struct CdiffGitError: Error, CustomStringConvertible {
    let description: String
}

/// Opérations git du visualiseur. Synchrone : appelé hors du fil principal.
enum CdiffGit {
    private static let maxBytes = 4 * 1024 * 1024

    static func handle(_ request: CdiffGitRequest) throws -> Any {
        let p = request.params
        guard let repoParam = p["repo"] else { throw CdiffGitError(description: "Dépôt manquant") }
        let root = try repoRoot(repoParam)
        func path() throws -> String {
            guard let value = p["path"] else { throw CdiffGitError(description: "Chemin manquant") }
            _ = try safeURL(root: root, path: value)
            return value
        }
        switch request.method {
        case "status":
            return ["root": root, "files": try status(root)]
        case "diffSource":
            return try diffSource(root, path: try path())
        case "save":
            try Data((p["content"] ?? "").utf8).write(to: try safeURL(root: root, path: try path()), options: .atomic)
            return true
        case "stageContent":
            try stageContent(root, path: try path(), content: p["content"] ?? "")
            return true
        case "stageFile":
            _ = try git(["add", "-A", "--", try path()], root)
            return true
        case "unstageFile":
            let file = try path()
            if (try? git(["rev-parse", "--verify", "HEAD"], root)) != nil {
                _ = try git(["reset", "-q", "--", file], root)
            } else {
                _ = try git(["rm", "-q", "--cached", "--", file], root)
            }
            return true
        case "commit":
            let message = p["message"] ?? ""
            guard !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                throw CdiffGitError(description: "Message de commit vide")
            }
            _ = try git(["commit", "-q", "-m", message], root)
            return try headSha(root)
        default:
            throw CdiffGitError(description: "Méthode inconnue : \(request.method)")
        }
    }

    // MARK: - Opérations

    private static func status(_ root: String) throws -> [[String: Any]] {
        let out = try git(["status", "--porcelain=v1", "-z", "--untracked-files=all"], root)
        let parts = String(decoding: out, as: UTF8.self).split(separator: "\0").map(String.init)
        var files: [[String: Any]] = []
        var i = 0
        while i < parts.count {
            let entry = parts[i]
            i += 1
            guard entry.count > 3 else { continue }
            let xy = Array(entry.prefix(2))
            let filePath = String(entry.dropFirst(3))
            var file: [String: Any] = [
                "path": filePath,
                "staged": xy[0] != " " && xy[0] != "?",
                "unstaged": xy[1] != " ",
            ]
            if xy == ["?", "?"] {
                file["status"] = "untracked"
            } else if xy.contains("R") {
                file["status"] = "renamed"
                if i < parts.count { file["origPath"] = parts[i]; i += 1 }
            } else if xy.contains("D") {
                file["status"] = "deleted"
            } else if xy.contains("A") {
                file["status"] = "added"
            } else {
                file["status"] = "modified"
            }
            files.append(file)
        }
        return files.sorted { ($0["path"] as? String ?? "") < ($1["path"] as? String ?? "") }
    }

    private static func diffSource(_ root: String, path: String) throws -> [String: Any] {
        let file = try status(root).first { $0["path"] as? String == path }
        let status = file?["status"] as? String ?? "modified"
        let headPath = file?["origPath"] as? String ?? path
        let base = (try? git(["show", "HEAD:\(headPath)"], root)) ?? Data()
        let index = (try? git(["show", ":\(path)"], root)) ?? base
        let url = try safeURL(root: root, path: path)
        var local = Data()
        if FileManager.default.fileExists(atPath: url.path) {
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0
            guard size <= maxBytes else { throw CdiffGitError(description: "Fichier trop gros pour le diff") }
            local = try Data(contentsOf: url)
        }
        let binary = base.contains(0) || local.contains(0)
        let sha = try? headSha(root)
        func text(_ data: Data) -> String { binary ? "" : String(decoding: data, as: UTF8.self) }
        return [
            "path": path,
            "status": status,
            "base": text(base),
            "local": text(local),
            "index": text(index),
            "baseLabel": sha.map { "HEAD (\($0))" } ?? "HEAD",
            "localEditable": status != "deleted" && !binary,
            "binary": binary,
        ]
    }

    /// Écrit un contenu précis dans l'index sans toucher au fichier (staging bloc par bloc).
    private static func stageContent(_ root: String, path: String, content: String) throws {
        let sha = String(decoding: try git(["hash-object", "-w", "--stdin"], root, input: Data(content.utf8)), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let ls = String(decoding: try git(["ls-files", "-s", "--", path], root), as: UTF8.self)
        var mode = ls.split(separator: " ").first.map(String.init) ?? ""
        if mode.isEmpty {
            let attributes = try? FileManager.default.attributesOfItem(atPath: try safeURL(root: root, path: path).path)
            let perms = attributes?[.posixPermissions] as? Int ?? 0
            mode = perms & 0o111 != 0 ? "100755" : "100644"
        }
        _ = try git(["update-index", "--add", "--cacheinfo", "\(mode),\(sha),\(path)"], root)
    }

    private static func headSha(_ root: String) throws -> String {
        String(decoding: try git(["rev-parse", "--short", "HEAD"], root), as: UTF8.self)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: - Sécurité des chemins

    private static func repoRoot(_ directory: String) throws -> String {
        let out = try git(["rev-parse", "--show-toplevel"], directory)
        return String(decoding: out, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func safeURL(root: String, path: String) throws -> URL {
        let rootURL = URL(fileURLWithPath: root, isDirectory: true).standardizedFileURL
        let url = URL(fileURLWithPath: path, relativeTo: rootURL).standardizedFileURL
        guard url.path.hasPrefix(rootURL.path + "/") else {
            throw CdiffGitError(description: "Chemin hors du dépôt : \(path)")
        }
        return url
    }

    // MARK: - Exécution de git

    private final class DataBox: @unchecked Sendable {
        var data = Data()
    }

    private static func git(_ args: [String], _ cwd: String, input: Data? = nil) throws -> Data {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = args
        process.currentDirectoryURL = URL(fileURLWithPath: cwd, isDirectory: true)
        var env = ProcessInfo.processInfo.environment
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["GIT_OPTIONAL_LOCKS"] = "0"
        process.environment = env
        let stdout = Pipe()
        let stderr = Pipe()
        let stdin = Pipe()
        process.standardOutput = stdout
        process.standardError = stderr
        process.standardInput = stdin
        try process.run()
        if let input {
            stdin.fileHandleForWriting.write(input)
        }
        try? stdin.fileHandleForWriting.close()
        let errBox = DataBox()
        let group = DispatchGroup()
        group.enter()
        DispatchQueue.global(qos: .userInitiated).async {
            errBox.data = stderr.fileHandleForReading.readDataToEndOfFile()
            group.leave()
        }
        let out = stdout.fileHandleForReading.readDataToEndOfFile()
        group.wait()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else {
            let message = String(decoding: errBox.data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
            throw CdiffGitError(description: message.isEmpty ? "git \(args.first ?? "") a échoué" : message)
        }
        guard out.count <= maxBytes * 2 else { throw CdiffGitError(description: "Sortie git trop volumineuse") }
        return out
    }
}
