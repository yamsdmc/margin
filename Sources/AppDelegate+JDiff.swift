import AppKit
import Foundation
import CmuxSettings
import CmuxWorkspaces
import CmuxControlSocket

/// Opens the JetBrains-style diff (cdiff) from the app: ⌘⌃⇧J shortcut and the
/// "Open JetBrains-style Diff" palette command. Runs the bundled `cmux jdiff` CLI
/// on the active terminal's directory, like `openDiffViewerForFocusedWorkspace`.
extension AppDelegate {
    private static var jdiffProcesses: [Int32: Process] = [:]

    @discardableResult
    func openJDiffForFocusedWorkspace(for tabManager: TabManager?) -> Bool {
        guard let workspace = tabManager?.selectedWorkspace else { return false }
        return openJDiff(workspace: workspace, cwd: nil, surfaceId: nil)
    }

    /// Opens the diff of the repository containing `cwd` (default: the directory of
    /// `workspace`'s active terminal) in a pane next to `surfaceId` (default: the focused one).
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
                if failed { NSSound.beep() } // e.g. directory outside a git repository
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
