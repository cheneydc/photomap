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

#[tauri::command]
fn pick_directory(app: tauri::AppHandle) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let file = app.dialog()
        .file()
        .blocking_pick_folder();
    Ok(file.map(|f| f.to_string()))
}

fn find_node() -> Option<PathBuf> {
    if let Some(home) = dirs::home_dir() {
        let nvm_dir = home.join(".nvm/versions/node");
        if let Ok(entries) = std::fs::read_dir(&nvm_dir) {
            for entry in entries.flatten() {
                let node = entry.path().join("bin/node");
                if node.exists() {
                    return Some(node);
                }
            }
        }
    }
    let candidates = vec![
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/usr/bin/node",
        "/bin/node",
    ];
    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn start_server(resource_dir: PathBuf) -> Result<(Child, u16), String> {
    let server_path = resource_dir.join("server-dist/server.js");
    let server_str = server_path.to_string_lossy().to_string();

    let mut path = std::env::var("PATH").unwrap_or_default();
    let extra = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";
    if !path.is_empty() {
        path = format!("{}:{}", extra, path);
    } else {
        path = extra.to_string();
    }

    let node = find_node().unwrap_or_else(|| PathBuf::from("node"));

    let mut child = Command::new(node)
        .arg(&server_str)
        .arg("--port=0")
        .current_dir(&resource_dir)
        .env("PATH", &path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn server: {}", e))?;

    let stderr = child.stderr.take().ok_or("No stderr")?;
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines() {
            if let Ok(line) = line {
                eprintln!("[server] {}", line);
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
        .plugin(tauri_plugin_dialog::init())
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
        .invoke_handler(tauri::generate_handler![open_dir, pick_directory])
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
