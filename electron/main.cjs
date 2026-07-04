const { app, BrowserWindow, globalShortcut, shell } = require("electron")
const { spawn } = require("child_process")
const path = require("path")
const { homedir } = require("os")

let win = null
let serverProc = null

function startServer() {
  return new Promise((resolve, reject) => {
    const serverPath = path.join(__dirname, "..", "src", "server.ts")
    serverProc = spawn("npx", ["tsx", serverPath], {
      stdio: ["pipe", "pipe", "pipe"],
      cwd: path.join(__dirname, ".."),
    })

    let resolved = false

    serverProc.stderr.on("data", (data) => {
      const msg = data.toString()
      process.stderr.write(msg)
      if (!resolved) {
        const match = msg.match(/localhost:(\d+)/)
        if (match) {
          resolved = true
          resolve(parseInt(match[1]))
        }
      }
    })

    serverProc.on("error", reject)
    serverProc.on("exit", (code) => {
      if (!resolved) reject(new Error(`Server exited with code ${code}`))
    })
  })
}

async function createWindow() {
  const port = await startServer()

  win = new BrowserWindow({
    width: 800,
    height: 720,
    minWidth: 600,
    minHeight: 600,
    title: "PhotoMap",
    backgroundColor: "#0F0F12",
    icon: path.join(__dirname, "icon.icns"),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  win.loadURL(`http://localhost:${port}`)

  win.on("closed", () => {
    win = null
  })

  globalShortcut.register("CommandOrControl+O", () => {
    shell.openPath(path.join(homedir(), "PhotoMap"))
  })
}

app.whenReady().then(createWindow)

app.on("window-all-closed", () => {
  globalShortcut.unregisterAll()
  if (serverProc) serverProc.kill()
  app.quit()
})

app.on("activate", () => {
  if (win === null) createWindow()
})
