import Foundation

/// `cmux jdiff [dossier]` : ouvre le diff façon JetBrains (cdiff) du dépôt git
/// dans un panneau à côté du terminal. La page est servie par le schéma
/// `cmux-diff-viewer` (liste blanche par session) et parle à git via le pont
/// Swift `cdiffGit` (Sources/Panels/CdiffGitBridge.swift).
extension CMUXCLI {
    func runJDiffCommand(
        commandArgs: [String],
        socketPath: String,
        explicitPassword: String?,
        jsonOutput: Bool,
        idFormat: CLIIDFormat
    ) throws {
        var directoryArg: String?
        var focus = true
        var index = 0
        while index < commandArgs.count {
            let arg = commandArgs[index]
            switch arg {
            case "--no-focus":
                focus = false
            case "--cwd":
                index += 1
                guard index < commandArgs.count else { throw CLIError(message: "--cwd attend un dossier") }
                directoryArg = commandArgs[index]
            case "-h", "--help":
                print("Usage: cmux jdiff [dossier] [--no-focus]\nOuvre le diff git façon JetBrains du dépôt (par défaut : dossier courant).")
                return
            default:
                guard !arg.hasPrefix("-"), directoryArg == nil else {
                    throw CLIError(message: "Argument inconnu : \(arg). Usage : cmux jdiff [dossier] [--no-focus]")
                }
                directoryArg = arg
            }
            index += 1
        }

        let repo = try jdiffRepoRoot(resolvePath(directoryArg ?? FileManager.default.currentDirectoryPath))
        let template = try jdiffTemplateURL(socketPath: socketPath)
        var html = try String(contentsOf: template, encoding: .utf8)
        var config: [String: String] = ["repo": repo]
        // Terminal d'origine : c'est là que « Envoyer les retours » colle le prompt.
        if let surface = ProcessInfo.processInfo.environment["CMUX_SURFACE_ID"],
           UUID(uuidString: surface) != nil {
            config["terminal"] = surface
        }
        let configData = try JSONSerialization.data(withJSONObject: config)
        let configJSON = String(decoding: configData, as: UTF8.self).replacingOccurrences(of: "<", with: "\\u003c")
        html = html.replacingOccurrences(
            of: "<!--CDIFF_CONFIG-->",
            with: "<script>window.__CDIFF__ = \(configJSON);</script>"
        )

        let directory = try diffViewerDirectory()
        let token = UUID().uuidString.lowercased()
        guard let origin = URL(string: "\(DiffViewerURLMapper.scheme)://\(token)") else {
            throw CLIError(message: "Impossible de construire l'URL du visualiseur")
        }
        let mapper = DiffViewerURLMapper(token: token, rootDirectory: directory, origin: origin)
        let pageURL = directory.appendingPathComponent("cdiff-\(token.prefix(8)).html", isDirectory: false)
        try html.write(to: pageURL, atomically: true, encoding: .utf8)
        let allowedFile = try mapper.allowedFile(fileURL: pageURL, mimeType: "text/html")
        let viewerURL = try mapper.viewerURL(for: pageURL)

        let client = try connectClient(socketPath: socketPath, explicitPassword: explicitPassword, launchIfNeeded: true)
        defer { client.close() }
        let environment = ProcessInfo.processInfo.environment
        var params: [String: Any] = [
            "url": viewerURL.absoluteString,
            "focus": focus,
            "show_omnibar": false,
            "transparent_background": false,
            "bypass_remote_proxy": true,
            "diff_viewer_token": token,
            "diff_viewer_files": [allowedFile.jsonObject],
        ]
        if let workspace = try normalizeWorkspaceHandle(environment["CMUX_WORKSPACE_ID"], client: client) {
            params["workspace_id"] = workspace
        }
        if let surface = try normalizeSurfaceHandle(
            environment["CMUX_SURFACE_ID"], client: client, workspaceHandle: params["workspace_id"] as? String
        ) {
            params["surface_id"] = surface
        }
        let payload = try client.sendV2(method: "browser.open_split", params: params)
        if jsonOutput {
            var response = payload
            response["url"] = viewerURL.absoluteString
            response["repo"] = repo
            print(jsonString(formatIDs(response, mode: idFormat)))
        } else {
            let surfaceText = formatHandle(payload, kind: "surface", idFormat: idFormat) ?? "unknown"
            print("OK surface=\(surfaceText) repo=\(repo)")
        }
    }

    /// `cdiff.html` est embarqué à côté de l'app web du diff : Resources/markdown-viewer/cdiff/.
    private func jdiffTemplateURL(socketPath: String) throws -> URL {
        let webviews = try diffViewerBundledAssetDirectory(runtime: diffViewerRuntime(socketPath: socketPath))
        let url = webviews.deletingLastPathComponent()
            .appendingPathComponent("cdiff", isDirectory: true)
            .appendingPathComponent("cdiff.html", isDirectory: false)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw CLIError(message: "cdiff.html introuvable dans l'app (\(url.path))")
        }
        return url
    }

    private func jdiffRepoRoot(_ directory: String) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["rev-parse", "--show-toplevel"]
        process.currentDirectoryURL = URL(fileURLWithPath: directory, isDirectory: true)
        let output = Pipe()
        process.standardOutput = output
        process.standardError = Pipe()
        try process.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else {
            throw CLIError(message: "Pas un dépôt git : \(directory)")
        }
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
