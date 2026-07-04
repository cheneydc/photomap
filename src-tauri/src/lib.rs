use std::io::{BufRead, BufReader};
use std::path::PathBuf;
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

fn find_npx() -> Option<PathBuf> {
    let candidates = vec![
        "/opt/homebrew/bin/npx",
        "/usr/local/bin/npx",
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            let dir = p.parent().unwrap();
            let npx = dir.join("npx");
            if npx.exists() {
                return Some(npx);
            }
            let node = dir.join("node");
            if node.exists() {
                return Some(node);
            }
        }
    }
    None
}

fn start_server(resource_dir: PathBuf) -> Result<(Child, u16), String> {
    let server_path = resource_dir.join("src/server.ts");
    let server_str = server_path.to_string_lossy().to_string();

    let mut path = std::env::var("PATH").unwrap_or_default();
    let extra = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";
    if !path.is_empty() {
        path = format!("{}:{}", extra, path);
    } else {
        path = extra.to_string();
    }

    let mut cmd = if let Some(npx) = find_npx() {
        let mut c = Command::new(npx);
        c.args(["tsx", &server_str, "--port=0"]);
        c
    } else {
        let mut c = Command::new("npx");
        c.args(["tsx", &server_str, "--port=0"]);
        c
    };

    let mut child = cmd
        .env("PATH", &path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn server: {}", e))?;

    // Read stderr in background to detect errors
    let stderr = child.stderr.take().ok_or("No stderr")?;
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines() {
            if let Ok(line) = line {
                if let Some(err) = line.strip_prefix("SERVER_ERROR:") {
                    eprintln!("Server error: {}", err);
                }
            }
        }
    });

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
            let resource_dir = app
                .path()
                .resource_dir()
                .expect("failed to resolve resource dir");

            let (child, port) = start_server(resource_dir).expect("Failed to start Node.js server");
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
