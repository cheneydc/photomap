use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

struct ServerProcess(Mutex<Child>);

#[tauri::command]
fn open_dir() {
    let home = dirs::home_dir().unwrap_or_default();
    let path = home.join("PhotoMap");
    let path_str = path.to_string_lossy().to_string();
    let _ = std::process::Command::new("open")
        .arg(&path_str)
        .spawn();
}

fn start_server() -> Result<(Child, u16), String> {
    let mut child = Command::new("npx")
        .args(["tsx", "src/server.ts", "--port=0"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to start server: {}", e))?;

    let stdout = child.stdout.take().ok_or("No stdout")?;
    let reader = BufReader::new(stdout);

    for line in reader.lines() {
        let line = line.map_err(|e| format!("Failed to read stdout: {}", e))?;
        if let Some(port_str) = line.strip_prefix("PORT:") {
            let port: u16 = port_str
                .parse()
                .map_err(|e| format!("Invalid port: {}", e))?;
            return Ok((child, port));
        }
    }

    Err("Server did not report port".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let (child, port) = start_server().expect("Failed to start Node.js server");
            app.manage(ServerProcess(Mutex::new(child)));

            let url = format!("http://localhost:{}", port);

            let _window = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External(url.parse().unwrap()),
            )
            .title("PhotoMap")
            .inner_size(800.0, 720.0)
            .min_inner_size(600.0, 600.0)
            .resizable(true)
            .build()?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![open_dir])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { .. } = event {
                if let Some(state) = window.try_state::<ServerProcess>() {
                    if let Ok(mut child) = state.0.lock() {
                        let _ = child.kill();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
