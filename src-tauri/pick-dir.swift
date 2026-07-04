import AppKit

let panel = NSOpenPanel()
panel.canChooseDirectories = true
panel.canChooseFiles = false
panel.canCreateDirectories = true
panel.message = "Select photo directory"
panel.prompt = "Select"

if panel.runModal() == .OK, let url = panel.url {
    print(url.path)
}
