import AppKit
import Foundation
import CmuxSettings
import CmuxWorkspaces
import CmuxControlSocket

/// Ouverture du diff façon JetBrains (cdiff) depuis l'app : raccourci ⌘⌃⇧J et
/// palette « Open JetBrains-style Diff ». Lance le CLI embarqué `cmux jdiff`
/// sur le dossier du terminal actif, comme `openDiffViewerForFocusedWorkspace`.
extension AppDelegate {
    private static var jdiffProcesses: [Int32: Process] = [:]

    @discardableResult
    func openJDiffForFocusedWorkspace(for tabManager: TabManager?) -> Bool {
        guard let workspace = tabManager?.selectedWorkspace else { return false }
        return openJDiff(workspace: workspace, cwd: nil, surfaceId: nil)
    }

    /// Ouvre le diff du dépôt contenant `cwd` (par défaut : dossier du terminal actif
    /// de `workspace`) dans un panneau à côté de `surfaceId` (par défaut : le focus).
    @discardableResult
    func openJDiff(workspace: Workspace, cwd: String?, surfaceId: UUID?) -> Bool {
        guard let cliURL = Bundle.main.resourceURL?.appendingPathComponent("bin/cmux"),
              FileManager.default.isExecutableFile(atPath: cliURL.path) else {
            return false
        }
        let socketPath = TerminalController.shared.activeSocketPath(
            preferredPath: SocketControlSettings.socketPath()
        )
        let cwd = cwd ?? workspace.resolvedWorkingDirectory()
            ?? FileManager.default.homeDirectoryForCurrentUser.path

        let process = Process()
        process.executableURL = cliURL
        process.arguments = ["--socket", socketPath, "jdiff", "--cwd", cwd]
        var environment = ProcessInfo.processInfo.environment
        environment["CMUX_SOCKET_PATH"] = socketPath
        environment["CMUX_BUNDLED_CLI_PATH"] = cliURL.path
        environment["CMUX_WORKSPACE_ID"] = workspace.id.uuidString
        if let surfaceId = surfaceId ?? workspace.focusedPanelId {
            environment["CMUX_SURFACE_ID"] = surfaceId.uuidString
        }
        environment.removeValue(forKey: "CMUX_SOCKET")
        process.environment = environment
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { finished in
            let pid = finished.processIdentifier
            let failed = finished.terminationStatus != 0
            Task { @MainActor in
                AppDelegate.jdiffProcesses.removeValue(forKey: pid)
                if failed { NSSound.beep() } // ex. dossier hors d'un dépôt git
            }
        }
        do {
            try process.run()
            Self.jdiffProcesses[process.processIdentifier] = process
            return true
        } catch {
            return false
        }
    }
}
