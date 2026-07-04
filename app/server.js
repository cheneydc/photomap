import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import { platform } from "node:os";
import { JOURNALS_DIR, runPipeline } from "./index.js";
function openDir() {
    const cmd = platform() === "darwin" ? "open" : "xdg-open";
    execSync(`${cmd} "${JOURNALS_DIR}"`);
}
function parseBody(req) {
    return new Promise((resolve) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk.toString()));
        req.on("end", () => resolve(body));
    });
}
async function handleAPI(req, res) {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (req.method === "GET" && url.pathname === "/journals") {
        try {
            const data = await readFile(`${JOURNALS_DIR}/journals.json`, "utf-8");
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(data);
        }
        catch {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end("[]");
        }
        return;
    }
    if (req.method === "GET" && url.pathname === "/open-dir") {
        openDir();
        res.writeHead(200);
        res.end("ok");
        return;
    }
    if (req.method === "POST" && url.pathname === "/generate") {
        const body = JSON.parse(await parseBody(req));
        const dir = body.dir;
        const aiConfig = body.aiEndpoint && body.aiModel
            ? { endpoint: body.aiEndpoint, model: body.aiModel, apiKey: body.aiKey || undefined }
            : undefined;
        if (!dir) {
            res.writeHead(400);
            res.end(JSON.stringify({ error: "Directory is required" }));
            return;
        }
        const writeLine = (line) => {
            res.write(JSON.stringify({ line }) + "\n");
        };
        res.writeHead(200, {
            "Content-Type": "application/x-ndjson",
            "Cache-Control": "no-cache",
            Connection: "keep-alive",
        });
        try {
            const origStderr = process.stderr.write.bind(process.stderr);
            const origStdout = process.stdout.write.bind(process.stdout);
            const write = (msg) => {
                writeLine(msg.trimEnd());
                origStderr(msg);
            };
            process.stderr.write = write;
            process.stdout.write = write;
            const outPath = await runPipeline(dir, aiConfig);
            process.stderr.write = origStderr;
            process.stdout.write = origStdout;
            writeLine(`DONE:${outPath}`);
        }
        catch (err) {
            writeLine(`ERROR:${err instanceof Error ? err.message : String(err)}`);
        }
        res.end();
        return;
    }
    res.writeHead(404);
    res.end("Not found");
}
function serveHTML(res) {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PhotoMap</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Satoshi:wght@400;500;600;700&display=swap" rel="stylesheet" />
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #0F0F12;
    --surface: #1A1A23;
    --text: #F1F0EC;
    --muted: #8B8B8B;
    --border: rgba(241,240,236,0.08);
    --accent: #E8A84C;
    --font: 'Satoshi', -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
    --mono: 'JetBrains Mono', 'SF Mono', 'Fira Code', monospace;
  }
  html { background: var(--bg); color: var(--text); font-family: var(--font); }
  body { max-width: 680px; margin: 0 auto; padding: 2rem 1.5rem 3rem; min-height: 100dvh; }

  h1 { font-size: clamp(1.25rem, 3vw, 1.75rem); font-weight: 700; letter-spacing: -0.02em; }
  .subtitle { font-size: 0.8125rem; color: var(--muted); margin-top: 0.25rem; }
  .header-row { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 2rem; }
  .header-row button {
    background: none; border: 1px solid var(--border); color: var(--muted);
    padding: 0.375rem 0.75rem; border-radius: 0.5rem; cursor: pointer;
    font-size: 0.75rem; font-family: var(--mono); transition: all 0.2s;
  }
  .header-row button:hover { color: var(--text); border-color: var(--muted); }

  .section-label { font-size: 0.6875rem; color: var(--muted); font-family: var(--mono); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.5rem; margin-top: 1.25rem; }

  .field { margin-bottom: 0.75rem; }
  .field label { display: block; font-size: 0.75rem; font-weight: 500; color: var(--muted); margin-bottom: 0.25rem; }
  .field input {
    width: 100%; padding: 0.625rem 0.75rem;
    background: var(--surface); border: 1px solid var(--border); border-radius: 0.5rem;
    color: var(--text); font-size: 0.8125rem; font-family: var(--mono);
    outline: none; transition: border-color 0.2s;
  }
  .field input:focus { border-color: var(--accent); }
  .field input::placeholder { color: rgba(139,139,139,0.4); }

  .ai-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  .ai-grid .field:nth-child(3) { grid-column: 1 / -1; }

  .btn-generate {
    width: 100%; margin-top: 1rem; padding: 0.75rem;
    background: var(--accent); color: #0F0F12; border: none; border-radius: 0.75rem;
    font-size: 0.9375rem; font-weight: 600; font-family: var(--font);
    cursor: pointer; transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
    letter-spacing: -0.01em;
  }
  .btn-generate:hover { transform: scale(1.02); }
  .btn-generate:active { transform: scale(0.98); }
  .btn-generate:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }

  #log {
    margin-top: 0.75rem; padding: 0.75rem 1rem;
    background: var(--surface); border: 1px solid var(--border); border-radius: 0.75rem;
    font-family: var(--mono); font-size: 0.75rem; color: var(--muted);
    min-height: 4rem; max-height: 10rem; overflow-y: auto; white-space: pre-wrap;
    line-height: 1.6;
  }
  #log .done { color: #6BBF8A; }
  #log .error { color: #BF6B6B; }

  .journals-label { display: flex; justify-content: space-between; align-items: center; }
  .journals-label span { font-size: 0.6875rem; color: var(--muted); font-family: var(--mono); cursor: pointer; }
  .journals-label span:hover { color: var(--accent); }

  #journals {
    margin-top: 0.75rem; display: flex; gap: 0.75rem;
    overflow-x: auto; padding-bottom: 0.5rem;
    scroll-snap-type: x mandatory;
  }
  #journals::-webkit-scrollbar { height: 3px; }
  #journals::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }

  .journal-card {
    flex-shrink: 0; width: 140px; scroll-snap-align: start;
    cursor: pointer; transition: transform 0.2s;
  }
  .journal-card:hover { transform: translateY(-2px); }
  .journal-stack {
    position: relative; height: 80px; margin-bottom: 0.5rem;
  }
  .journal-stack img {
    position: absolute; width: 80px; height: 80px; border-radius: 0.5rem;
    object-fit: cover; border: 1px solid var(--border);
  }
  .journal-stack img:nth-child(2) { left: 8px; top: 4px; }
  .journal-stack img:nth-child(3) { left: 16px; top: 8px; }
  .journal-label {
    font-size: 0.6875rem; color: var(--muted); font-family: var(--mono);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    line-height: 1.4;
  }
  .journal-empty {
    font-size: 0.75rem; color: var(--muted); padding: 1rem 0;
  }

  .key-hint {
    position: fixed; bottom: 1rem; left: 50%; transform: translateX(-50%);
    font-size: 0.625rem; color: rgba(139,139,139,0.3); font-family: var(--mono);
    letter-spacing: 0.05em;
  }
</style>
</head>
<body>

<div class="header-row">
  <div>
    <h1>PhotoMap</h1>
    <div class="subtitle">Travel Photo Memory Map Generator</div>
  </div>
  <button onclick="openDir()" title="Open journals folder">&#128193; Open</button>
</div>

<div class="section-label">Photo Directory</div>
<div class="field">
  <input id="dir" type="text" placeholder="/Users/name/Photos/Japan-2024" autofocus />
</div>

<div class="section-label">AI Configuration (optional)</div>
<div class="ai-grid">
  <div class="field">
    <label>API Endpoint</label>
    <input id="aiEndpoint" type="text" placeholder="https://api.openai.com/v1/chat/completions" />
  </div>
  <div class="field">
    <label>Model</label>
    <input id="aiModel" type="text" placeholder="gpt-4o-mini" />
  </div>
  <div class="field">
    <label>API Key (optional, not needed for local models)</label>
    <input id="aiKey" type="password" placeholder="sk-... or leave empty" />
  </div>
</div>

<button class="btn-generate" id="generateBtn" onclick="generate()">Generate Map</button>

<div class="section-label" style="margin-top:1.5rem">Log</div>
<div id="log">Ready.</div>

<div class="section-label journals-label">
  <span>Journals</span>
  <span onclick="openDir()">Open folder &rarr;</span>
</div>
<div id="journals"></div>

<div class="key-hint">Cmd+O open &middot; Cmd+Enter generate &middot; Esc clear log</div>

<script>
const logEl = document.getElementById('log');
const btn = document.getElementById('generateBtn');
const journalsEl = document.getElementById('journals');

function log(line, cls) {
  const d = document.createElement('div');
  d.textContent = line;
  if (cls) d.className = cls;
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
}

async function generate() {
  const dir = document.getElementById('dir').value.trim();
  if (!dir) { log('Please enter a photo directory.', 'error'); return; }

  btn.disabled = true;
  btn.textContent = 'Generating...';
  logEl.innerHTML = '';

  const body = JSON.stringify({
    dir,
    aiEndpoint: document.getElementById('aiEndpoint').value.trim() || undefined,
    aiModel: document.getElementById('aiModel').value.trim() || undefined,
    aiKey: document.getElementById('aiKey').value || undefined,
  });

  const res = await fetch('/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const data = JSON.parse(line);
        if (data.line) {
          if (data.line.startsWith('DONE:')) {
            log('\\u2705 Generated: ' + data.line.slice(5), 'done');
            loadJournals();
          } else if (data.line.startsWith('ERROR:')) {
            log('\\u274c ' + data.line.slice(6), 'error');
          } else {
            log(data.line);
          }
        }
      } catch {}
    }
  }

  btn.disabled = false;
  btn.textContent = 'Generate Map';
}

function openDir() { fetch('/open-dir'); }

async function loadJournals() {
  const res = await fetch('/journals');
  const journals = await res.json();
  if (journals.length === 0) {
    journalsEl.innerHTML = '<div class="journal-empty">No journals yet. Generate your first map!</div>';
    return;
  }
  journalsEl.innerHTML = journals.map(j => {
    const thumbs = j.thumbnails.filter(Boolean).map((t, i) =>
      '<img src="' + t + '" style="z-index:' + (3 - i) + '" />'
    ).join('');
    return '<div class="journal-card" data-file="' + j.file.replace(/"/g, '&quot;') + '">' +
      '<div class="journal-stack">' + thumbs + '</div>' +
      '<div class="journal-label">' + j.label + '</div></div>';
  }).join('');
}

function openJournal(file) {
  window.open('file://' + encodeURI('${JOURNALS_DIR}/' + file));
}

journalsEl.addEventListener('click', function(e) {
  const card = e.target.closest('.journal-card');
  if (card) openJournal(card.dataset.file);
});

document.addEventListener('keydown', function(e) {
  if ((e.metaKey || e.ctrlKey) && e.key === 'o') { e.preventDefault(); openDir(); }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); generate(); }
  if (e.key === 'Escape') { logEl.innerHTML = '<div>Ready.</div>'; }
});

loadJournals();
</script>
</body>
</html>`);
}
export async function startServer(port, openBrowser = true) {
    const server = createServer((req, res) => {
        if (req.url === "/" || req.url === "") {
            serveHTML(res);
        }
        else {
            handleAPI(req, res);
        }
    });
    return new Promise((resolve) => {
        server.listen(port, () => {
            const addr = server.address();
            const actualPort = typeof addr === "object" && addr ? addr.port : port;
            const url = `http://localhost:${actualPort}`;
            process.stderr.write(`PhotoMap GUI: ${url}\n`);
            process.stdout.write(`PORT:${actualPort}\n`);
            if (openBrowser) {
                const cmd = process.platform === "darwin" ? "open" : "xdg-open";
                execSync(`${cmd} ${url}`);
            }
            resolve(actualPort);
        });
    });
}
// Standalone entry
const isMain = process.argv[1]?.includes("server");
if (isMain) {
    const portArg = process.argv.find((a) => a.startsWith("--port="));
    const port = portArg ? parseInt(portArg.split("=")[1]) : 0;
    startServer(port, false).catch((err) => {
        process.stderr.write(`SERVER_ERROR:${err}\n`);
        process.exit(1);
    });
}
