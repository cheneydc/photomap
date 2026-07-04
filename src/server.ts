import { createServer, IncomingMessage, ServerResponse } from "node:http"
import { readFile, writeFile, mkdir } from "node:fs/promises"
import { join } from "node:path"
import { execSync, spawn } from "node:child_process"
import { platform } from "node:os"
import { JOURNALS_DIR, runPipeline } from "./index.js"
import type { AiConfig } from "./resolver.js"
import { testConnection } from "./resolver.js"

let currentChild: import("node:child_process").ChildProcess | null = null

function openDir() {
  const cmd = platform() === "darwin" ? "open" : "xdg-open"
  execSync(`mkdir -p "${JOURNALS_DIR}" && ${cmd} "${JOURNALS_DIR}"`)
}

function parseBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let body = ""
    req.on("data", (chunk: Buffer) => (body += chunk.toString()))
    req.on("end", () => resolve(body))
  })
}

async function handleAPI(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`)

  if (req.method === "GET" && url.pathname === "/journals") {
    try {
      const data = await readFile(`${JOURNALS_DIR}/journals.json`, "utf-8")
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(data)
    } catch {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end("[]")
    }
    return
  }

  if (req.method === "GET" && url.pathname === "/open-dir") {
    openDir()
    res.writeHead(200)
    res.end("ok")
    return
  }

  if (req.method === "GET" && url.pathname === "/pick-directory") {
    const { spawn } = await import("node:child_process")
    const child = spawn("/usr/bin/osascript", ["-e", 'POSIX path of (choose folder)'], {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 30000,
    })
    let stdout = ""
    child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString() })
    child.on("close", (code: number | null) => {
      const path = code === 0 ? stdout.trim() : null
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ path }))
    })
    child.on("error", () => {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ path: null }))
    })
    return
  }

  if (req.method === "POST" && url.pathname === "/test-ai") {
    const body = JSON.parse(await parseBody(req))
    const config: AiConfig = {
      endpoint: body.endpoint,
      model: body.model,
      apiKey: body.apiKey || undefined,
    }
    const result = await testConnection(config)
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify(result))
    return
  }

  if (req.method === "POST" && url.pathname === "/save-config") {
    const body = JSON.parse(await parseBody(req))
    await mkdir(JOURNALS_DIR, { recursive: true })
    await writeFile(join(JOURNALS_DIR, ".photomap-config.json"), JSON.stringify(body, null, 2), "utf-8")
    res.writeHead(200)
    res.end("ok")
    return
  }

  if (req.method === "GET" && url.pathname === "/load-config") {
    try {
      const data = await readFile(join(JOURNALS_DIR, ".photomap-config.json"), "utf-8")
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(data)
    } catch {
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end("{}")
    }
    return
  }

  if (req.method === "POST" && url.pathname === "/cancel") {
    if (currentChild) {
      currentChild.kill()
      currentChild = null
    }
    res.writeHead(200)
    res.end("ok")
    return
  }

  if (req.method === "POST" && url.pathname === "/generate") {
    const body = JSON.parse(await parseBody(req))
    const dir: string = body.dir
    const aiEnabled = body.aiEnabled === true
    const aiConfig: AiConfig | undefined = aiEnabled && body.aiEndpoint && body.aiModel
      ? { endpoint: body.aiEndpoint, model: body.aiModel, apiKey: body.aiKey || undefined }
      : undefined

    if (!dir) {
      res.writeHead(400)
      res.end(JSON.stringify({ error: "Directory is required" }))
      return
    }

    const writeLine = (line: string) => {
      res.write(JSON.stringify({ line }) + "\n")
    }

    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    })

    try {
      const origStderr = process.stderr.write.bind(process.stderr)
      const origStdout = process.stdout.write.bind(process.stdout)
      const write = (msg: string) => {
        writeLine(msg.trimEnd())
        origStderr(msg)
      }
      process.stderr.write = write as any
      process.stdout.write = write as any

      const promise = runPipeline(dir, aiConfig)
      currentChild = { kill: () => { /* pipeline can't be killed mid-step */ } } as any

      const outPath = await promise

      process.stderr.write = origStderr
      process.stdout.write = origStdout
      currentChild = null

      writeLine(`DONE:${outPath}`)
    } catch (err) {
      writeLine(`ERROR:${err instanceof Error ? err.message : String(err)}`)
    }
    res.end()
    return
  }

  res.writeHead(404)
  res.end("Not found")
}

function serveHTML(res: ServerResponse) {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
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

  /* Progress bar */
  #progress-wrap {
    margin-top: 0.75rem; display: none;
  }
  #progress-wrap.visible { display: block; }
  #progress-bar {
    width: 100%; height: 4px; background: var(--border); border-radius: 2px; overflow: hidden;
  }
  #progress-fill {
    height: 100%; width: 0%; background: var(--accent); border-radius: 2px;
    transition: width 0.3s ease;
  }
  #progress-label {
    font-size: 0.6875rem; color: var(--muted); font-family: var(--mono); margin-top: 0.375rem;
  }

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
    <div class="subtitle" data-i18n="subtitle">Travel Photo Memory Map Generator</div>
  </div>
  <div style="display:flex;gap:0.5rem">
    <button onclick="toggleLang()" id="langBtn" title="Switch language">中</button>
  </div>
</div>

<div class="section-label" data-i18n="photoDir">Photo Directory</div>
<div class="field" style="display:flex;gap:0.5rem">
  <input id="dir" type="text" placeholder="/Users/name/Photos/Japan-2024" autofocus style="flex:1" />
  <button onclick="pickDir()" style="flex-shrink:0;padding:0.625rem 0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:0.5rem;color:var(--muted);cursor:pointer;font-size:0.8125rem">Browse</button>
</div>

<div class="section-label" data-i18n="aiConfig">AI Configuration</div>
<div style="display:flex;align-items:center;gap:0.5rem;margin-bottom:0.75rem">
  <label style="position:relative;display:inline-block;width:36px;height:20px;cursor:pointer">
    <input id="aiToggle" type="checkbox" onchange="toggleAiFields();saveAiConfig()" style="opacity:0;width:0;height:0" />
    <span style="position:absolute;inset:0;background:var(--border);border-radius:10px;transition:0.3s"></span>
    <span id="aiToggleKnob" style="position:absolute;left:2px;top:2px;width:16px;height:16px;background:var(--muted);border-radius:50%;transition:0.3s"></span>
  </label>
  <span id="aiToggleLabel" style="font-size:0.75rem;color:var(--muted);font-family:var(--mono)">AI Place Recognition</span>
</div>
<div id="aiFields" style="opacity:0.4;pointer-events:none">
<div class="ai-grid">
  <div class="field">
    <label data-i18n="endpoint">API Endpoint</label>
    <input id="aiEndpoint" oninput="saveAiConfig()" type="text" placeholder="https://api.openai.com/v1/chat/completions" />
  </div>
  <div class="field">
    <label data-i18n="model">Model</label>
    <input id="aiModel" oninput="saveAiConfig()" type="text" placeholder="gpt-4o-mini" />
  </div>
  <div class="field" style="grid-column:1/-1">
    <label data-i18n="apiKey">API Key (optional)</label>
    <div style="display:flex;gap:0.5rem">
      <input id="aiKey" oninput="saveAiConfig()" type="password" placeholder="sk-... or leave empty" style="flex:1" />
      <button id="testAiBtn" onclick="testAI()" style="flex-shrink:0;padding:0.625rem 0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:0.5rem;color:var(--muted);cursor:pointer;font-size:0.75rem;font-family:var(--mono);transition:all 0.2s;white-space:nowrap">Test</button>
    </div>
    <div id="testAiResult" style="font-size:0.6875rem;margin-top:0.25rem;font-family:var(--mono)"></div>
  </div>
</div>
</div>

<div style="display:flex;gap:0.5rem;margin-top:1rem">
  <button class="btn-generate" id="generateBtn" onclick="generate()" data-i18n="generate" style="flex:1">Generate Map</button>
  <button id="cancelBtn" onclick="cancelGenerate()" style="display:none;flex-shrink:0;padding:0.75rem 1rem;background:transparent;border:1px solid #BF6B6B;border-radius:0.75rem;color:#BF6B6B;cursor:pointer;font-size:0.8125rem;font-family:var(--font);transition:all 0.2s">Cancel</button>
</div>

<div id="progress-wrap">
  <div id="progress-bar"><div id="progress-fill"></div></div>
  <div id="progress-label"></div>
</div>

<div class="section-label" style="margin-top:1.5rem" data-i18n="log">Log</div>
<div id="log" data-i18n-placeholder="ready">Ready.</div>

<div class="section-label journals-label">
  <span data-i18n="journals">Journals</span>
  <span onclick="openDir()" data-i18n="openFolder">Open folder &rarr;</span>
</div>
<div id="journals"></div>

<div class="key-hint">Cmd+O open &middot; Cmd+Enter generate &middot; Esc clear log</div>

<script>
const LANG_KEY = 'photomap-lang';
const i18n = {
  zh: {
    subtitle: '旅游照片回忆地图生成器',
    photoDir: '照片目录',
    aiConfig: 'AI 配置（可选）',
    endpoint: 'API 端点',
    model: '模型',
    apiKey: 'API 密钥（可选）',
    generate: '生成地图',
    log: '运行日志',
    journals: '游记展示',
    openFolder: '打开文件夹',
    openBtn: '打开',
    browse: '浏览',
    noJournals: '还没有游记，生成第一个吧',
    ready: '就绪。',
    generating: '生成中...',
    scanning: '正在扫描照片',
    aiResolving: '正在 AI 识别地点',
    grouping: '正在按天分组',
    generatingPage: '正在生成页面',
    done: '✅ 已生成',
    error: '❌',
    enterDir: '请输入照片目录',
    testAi: '测试',
    testAiConnected: '连接成功',
    testAiMissing: '请填写 API Endpoint 和 Model',
  },
  en: {
    subtitle: 'Travel Photo Memory Map Generator',
    photoDir: 'Photo Directory',
    aiConfig: 'AI Configuration (optional)',
    endpoint: 'API Endpoint',
    model: 'Model',
    apiKey: 'API Key (optional)',
    generate: 'Generate Map',
    log: 'Log',
    journals: 'Journals',
    openFolder: 'Open folder',
    openBtn: 'Open',
    browse: 'Browse',
    noJournals: 'No journals yet. Generate your first map!',
    ready: 'Ready.',
    generating: 'Generating...',
    scanning: 'Scanning photos',
    aiResolving: 'AI resolving locations',
    grouping: 'Grouping by day',
    generatingPage: 'Generating page',
    done: '✅ Generated',
    error: '❌',
    enterDir: 'Please enter a photo directory.',
    testAi: 'Test',
    testAiConnected: 'Connected',
    testAiMissing: 'Please fill in API Endpoint and Model',
  }
};

let lang = localStorage.getItem(LANG_KEY) || 'en';

function t(key) {
  return i18n[lang][key] || key;
}

function applyLang() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    el.textContent = t(el.dataset.i18nPlaceholder);
  });
  document.getElementById('langBtn').textContent = lang === 'zh' ? 'EN' : '中';
  document.getElementById('generateBtn').textContent = t('generate');
}

function toggleLang() {
  lang = lang === 'zh' ? 'en' : 'zh';
  localStorage.setItem(LANG_KEY, lang);
  applyLang();
}

const logEl = document.getElementById('log');
const btn = document.getElementById('generateBtn');
const journalsEl = document.getElementById('journals');
const progressWrap = document.getElementById('progress-wrap');
const progressFill = document.getElementById('progress-fill');
const progressLabel = document.getElementById('progress-label');

function log(line, cls) {
  const d = document.createElement('div');
  d.textContent = line;
  if (cls) d.className = cls;
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
}

function setProgress(pct, label) {
  progressWrap.classList.add('visible');
  progressFill.style.width = pct + '%';
  progressLabel.textContent = label;
}

async function pickDir() {
  try {
    const res = await fetch('/pick-directory');
    const data = await res.json();
    if (data.path) document.getElementById('dir').value = data.path;
  } catch {
    log(t('error') + ' Directory picker unavailable. Please type the path manually.', 'error');
  }
}

async function saveAiConfig() {
  const data = {
    endpoint: document.getElementById('aiEndpoint').value.trim(),
    model: document.getElementById('aiModel').value.trim(),
    key: document.getElementById('aiKey').value,
    enabled: document.getElementById('aiToggle').checked,
  }
  localStorage.setItem('aiConfig', JSON.stringify(data))
  try { await fetch('/save-config', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data) }) } catch {}
}

async function loadAiConfig() {
  try {
    const res = await fetch('/load-config')
    const data = await res.json()
    if (data.endpoint) {
      document.getElementById('aiEndpoint').value = data.endpoint
      document.getElementById('aiModel').value = data.model || ''
      document.getElementById('aiKey').value = data.key || ''
      document.getElementById('aiToggle').checked = data.enabled === true
      toggleAiFields()
      return
    }
  } catch {}
  const saved = localStorage.getItem('aiConfig')
  if (saved) {
    try {
      const data = JSON.parse(saved)
      document.getElementById('aiEndpoint').value = data.endpoint || ''
      document.getElementById('aiModel').value = data.model || ''
      document.getElementById('aiKey').value = data.key || ''
      document.getElementById('aiToggle').checked = data.enabled === true
      toggleAiFields()
    } catch {}
  }
}

function toggleAiFields() {
  const on = document.getElementById('aiToggle').checked;
  const fields = document.getElementById('aiFields');
  fields.style.opacity = on ? '1' : '0.4';
  fields.style.pointerEvents = on ? 'auto' : 'none';
  const knob = document.getElementById('aiToggleKnob');
  const track = knob.previousElementSibling;
  if (on) {
    knob.style.left = '18px';
    knob.style.background = 'var(--accent)';
    track.style.background = 'rgba(232,168,76,0.3)';
  } else {
    knob.style.left = '2px';
    knob.style.background = 'var(--muted)';
    track.style.background = 'var(--border)';
  }
  document.getElementById('aiToggleLabel').textContent = on
    ? (lang === 'zh' ? 'AI 地点识别已开启' : 'AI Place Recognition On')
    : (lang === 'zh' ? 'AI 地点识别已关闭' : 'AI Place Recognition Off');
}

function loadAiConfig() {
  const ep = localStorage.getItem('aiEndpoint');
  const model = localStorage.getItem('aiModel');
  const key = localStorage.getItem('aiKey');
  if (ep) document.getElementById('aiEndpoint').value = ep;
  if (model) document.getElementById('aiModel').value = model;
  if (key) document.getElementById('aiKey').value = key;
}

async function testAI() {
  const endpoint = document.getElementById('aiEndpoint').value.trim();
  const model = document.getElementById('aiModel').value.trim();
  const apiKey = document.getElementById('aiKey').value;
  const resultEl = document.getElementById('testAiResult');
  const btn = document.getElementById('testAiBtn');

  if (!endpoint || !model) {
    resultEl.textContent = t('testAiMissing');
    resultEl.style.color = '#BF6B6B';
    return;
  }

  saveAiConfig();

  btn.disabled = true;
  btn.textContent = '...';
  resultEl.textContent = '';

  try {
    const res = await fetch('/test-ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint, model, apiKey }),
    });
    const data = await res.json();
    if (data.ok) {
      resultEl.textContent = '✅ ' + (lang === 'zh' ? '连接成功' : 'Connected');
      resultEl.style.color = '#6BBF8A';
    } else {
      resultEl.textContent = '❌ ' + (data.error || '');
      resultEl.style.color = '#BF6B6B';
    }
  } catch {
    resultEl.textContent = '❌ ' + (lang === 'zh' ? '请求失败' : 'Request failed');
    resultEl.style.color = '#BF6B6B';
  }

  btn.disabled = false;
  btn.textContent = (lang === 'zh' ? '测试' : 'Test');
}

async function generate() {
  const dir = document.getElementById('dir').value.trim();
  if (!dir) { log(t('enterDir'), 'error'); return; }

  saveAiConfig();

  btn.disabled = true;
  btn.textContent = t('generating');
  document.getElementById('cancelBtn').style.display = 'block';
  logEl.innerHTML = '<div>' + t('ready') + '</div>';
  progressWrap.classList.remove('visible');
  progressFill.style.width = '0%';

  const body = JSON.stringify({
    dir,
    aiEnabled: document.getElementById('aiToggle').checked,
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
          const msg = data.line;
          if (msg.startsWith('PROGRESS:')) {
            const parts = msg.split(':');
            const stage = parts[1];
            const cur = parseInt(parts[2]);
            const total = parseInt(parts[3]);
            let pct = 0;
            let label = '';
            if (stage === 'scan') {
              pct = Math.round((cur / total) * 20);
              label = t('scanning') + ' (' + cur + '/' + total + ')';
            } else if (stage === 'ai') {
              pct = 20 + Math.round((cur / total) * 40);
              label = t('aiResolving') + ' (' + cur + '/' + total + ')';
            } else if (stage === 'group') {
              pct = 60;
              label = t('grouping');
            } else if (stage === 'generate') {
              pct = 60 + Math.round((cur / total) * 35);
              label = t('generatingPage') + ' (' + cur + '/' + total + ')';
            }
            setProgress(pct, label);
          } else if (msg.startsWith('DONE:')) {
            setProgress(100, '');
            setTimeout(() => progressWrap.classList.remove('visible'), 2000);
            log(t('done') + ': ' + msg.slice(5), 'done');
            loadJournals();
          } else if (msg.startsWith('ERROR:')) {
            log(t('error') + ' ' + msg.slice(6), 'error');
          } else {
            log(msg);
          }
        }
      } catch {}
    }
  }

  btn.disabled = false;
  btn.textContent = t('generate');
  document.getElementById('cancelBtn').style.display = 'none';
}

async function cancelGenerate() {
  await fetch('/cancel', { method: 'POST' });
  log(t('error') + ' ' + (lang === 'zh' ? '已取消' : 'Cancelled'), 'error');
  btn.disabled = false;
  btn.textContent = t('generate');
  document.getElementById('cancelBtn').style.display = 'none';
  progressWrap.classList.remove('visible');
}

function openDir() { fetch('/open-dir'); }

async function loadJournals() {
  const res = await fetch('/journals');
  const journals = await res.json();
  if (journals.length === 0) {
    journalsEl.innerHTML = '<div class="journal-empty">' + t('noJournals') + '</div>';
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
  if (e.key === 'Escape') { logEl.innerHTML = '<div>' + t('ready') + '</div>'; }
});

applyLang();
loadAiConfig();
loadJournals();
</script>
</body>
</html>`)
}

export async function startServer(port: number, openBrowser = true): Promise<number> {
  const server = createServer((req, res) => {
    if (req.url === "/" || req.url === "") {
      serveHTML(res)
    } else {
      handleAPI(req, res)
    }
  })

  return new Promise<number>((resolve) => {
    server.listen(port, () => {
      const addr = server.address()
      const actualPort = typeof addr === "object" && addr ? addr.port : port
      const url = `http://localhost:${actualPort}`
      process.stderr.write(`PhotoMap GUI: ${url}\n`)
      process.stdout.write(`PORT:${actualPort}\n`)
      if (openBrowser) {
        const cmd = process.platform === "darwin" ? "open" : "xdg-open"
        execSync(`${cmd} ${url}`)
      }
      resolve(actualPort)
    })
  })
}

// Standalone entry
const isMain = process.argv[1]?.includes("server")
if (isMain) {
  const portArg = process.argv.find((a) => a.startsWith("--port="))
  const port = portArg ? parseInt(portArg.split("=")[1]) : 0
  startServer(port, false).catch((err: unknown) => {
    process.stderr.write(`SERVER_ERROR:${err}\n`)
    process.exit(1)
  })
}
