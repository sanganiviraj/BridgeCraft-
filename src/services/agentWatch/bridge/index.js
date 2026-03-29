const express = require('express');
const cors = require('cors');
const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');
const ngrok = require('@ngrok/ngrok');
const path = require('path');
const fs = require('fs');
const os = require('os');

// ─── Configuration ────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;
const CONFIG_FILE = path.join(__dirname, 'config.json');
const NGROK_AUTH_TOKEN = process.env.NGROK_AUTH_TOKEN;
const USE_NGROK = process.argv.includes('--ngrok');
const WATCH_DEBOUNCE_MS = 500;
const FILE_TREE_MAX_DEPTH = 3;
const IGNORED_DIRS = new Set(['node_modules', '.git', '.DS_Store', '.expo', '.next', 'dist', 'build', 'android', 'ios', 'vendor']);

// ─── State ────────────────────────────────────────────────────────────────────

let agentStatus = 'idle';
let workspacePath = null;
let fileTree = [];
let promptHistory = [];
let fileChangeLog = [];
let pendingPrompts = [];
let cancelRequested = false;
let publicUrl = null;
let watchDebounce = null;

// ─── Server Setup ─────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });
const clients = new Map();

// ─── WebSocket ────────────────────────────────────────────────────────────────

server.on('upgrade', (request, socket, head) => {
  wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request));
});

wss.on('connection', ws => {
  const clientId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  clients.set(clientId, { ws, id: clientId, connectedAt: Date.now() });

  ws.send(JSON.stringify({
    type: 'init',
    agentStatus,
    workspacePath,
    fileTree,
    promptHistory: promptHistory.slice(-50),
    fileChanges: fileChangeLog.slice(-20),
    connectedClients: clients.size,
    publicUrl,
  }));

  ws.on('message', raw => {
    try { handleMobileMessage(clientId, JSON.parse(raw.toString())); }
    catch { /* ignore malformed messages */ }
  });

  ws.on('close', () => clients.delete(clientId));
});

function broadcast(data) {
  const payload = JSON.stringify(data);
  for (const { ws: socket } of clients.values()) {
    if (socket.readyState === WebSocket.OPEN) socket.send(payload);
  }
}

function handleMobileMessage(clientId, msg) {
  switch (msg.type) {
    case 'request_file_tree':
      broadcast({ type: 'file_tree', tree: fileTree, workspacePath });
      break;

    case 'request_file':
      if (!workspacePath || !msg.path) return;
      try {
        const fullPath = path.join(workspacePath, msg.path);
        if (fs.existsSync(fullPath)) {
          const content = fs.readFileSync(fullPath, 'utf-8');
          broadcast({ type: 'file_content', path: msg.path, content, language: path.extname(msg.path).slice(1) });
        }
      } catch { /* ignore file read errors */ }
      break;

    case 'send_prompt':
      if (!msg.prompt) return;
      const promptItem = { id: Date.now().toString(), text: msg.prompt, timestamp: Date.now() };
      pendingPrompts.push(promptItem);
      promptHistory.push({ type: 'chat_message', role: 'user', content: msg.prompt, timestamp: Date.now() });
      if (workspacePath) {
        try {
          fs.appendFileSync(path.join(workspacePath, '.agent_prompts.log'), `[${new Date().toLocaleTimeString()}] MOBILE: ${msg.prompt}\n`);
        } catch { /* ignore */ }
      }
      broadcast({ type: 'prompt_queued', prompt: msg.prompt });
      break;

    case 'request_cancel':
      cancelRequested = true;
      broadcast({ type: 'cancel_requested' });
      break;
  }
}

// ─── File Tree ────────────────────────────────────────────────────────────────

function buildFileTree(dir, rel = '', depth = 0) {
  if (!fs.existsSync(dir) || depth > FILE_TREE_MAX_DEPTH) return [];
  try {
    return fs.readdirSync(dir)
      .filter(item => !IGNORED_DIRS.has(item))
      .map(item => {
        const fullPath = path.join(dir, item);
        const relativePath = path.join(rel, item);
        try {
          const isDir = fs.statSync(fullPath).isDirectory();
          return {
            name: item,
            type: isDir ? 'folder' : 'file',
            path: relativePath,
            children: isDir ? buildFileTree(fullPath, relativePath, depth + 1) : undefined,
          };
        } catch { return null; }
      })
      .filter(Boolean);
  } catch { return []; }
}

function countFiles(nodes) {
  return nodes.reduce((s, n) => s + (n.type === 'file' ? 1 : countFiles(n.children ?? [])), 0);
}

function startWatching(wsPath) {
  fs.watch(wsPath, { recursive: true }, (event, filename) => {
    if (!filename || filename.includes('node_modules') || filename.includes('.git')) return;
    clearTimeout(watchDebounce);
    watchDebounce = setTimeout(() => {
      const fullPath = path.join(wsPath, filename);
      try {
        if (fs.existsSync(fullPath)) {
          const content = fs.readFileSync(fullPath, 'utf-8');
          broadcast({ type: 'file_changed', path: filename, content });
        }
      } catch { /* ignore */ }
    }, WATCH_DEBOUNCE_MS);
  });
}

// ─── REST API ─────────────────────────────────────────────────────────────────

app.get('/health', (req, res) => res.json({
  status: 'ok',
  agentStatus,
  clients: clients.size,
  workspacePath,
  fileCount: countFiles(fileTree),
  pendingPrompts: pendingPrompts.length,
  publicUrl,
  isNgrok: USE_NGROK,
}));

app.post('/workspace', (req, res) => {
  const { path: wsPath } = req.body;
  if (!wsPath) return res.status(400).json({ error: 'path is required' });

  workspacePath = wsPath;
  try { fs.writeFileSync(CONFIG_FILE, JSON.stringify({ workspacePath })); } catch { /* ignore */ }

  startWatching(wsPath);
  fileTree = buildFileTree(wsPath);
  broadcast({ type: 'file_tree', tree: fileTree, workspacePath });
  res.json({ success: true, fileCount: countFiles(fileTree) });
});

app.get('/workspace/refresh', (req, res) => {
  if (!workspacePath) return res.status(400).json({ error: 'No workspace set' });
  fileTree = buildFileTree(workspacePath);
  broadcast({ type: 'file_tree', tree: fileTree, workspacePath });
  res.json({ success: true, fileCount: countFiles(fileTree) });
});

app.post('/event', (req, res) => {
  const { type, data } = req.body;

  switch (type) {
    case 'agent_status':
      agentStatus = data.status ?? 'idle';
      broadcast({ type: 'agent_status', ...data });
      break;

    case 'chat_message':
      promptHistory.push({ type: 'chat_message', ...data });
      broadcast({ type: 'chat_message', ...data });
      break;

    case 'file_update':
      broadcast({ type: 'file_update', ...data });
      break;

    case 'file_tree':
      fileTree = data.tree ?? [];
      broadcast({ type: 'file_tree', tree: fileTree, workspacePath });
      break;
  }

  res.json({ success: true });
});

app.get('/prompts/pending', (req, res) => res.json({ prompts: pendingPrompts, cancelRequested }));

app.post('/prompts/clear', (req, res) => {
  const { ids } = req.body;
  pendingPrompts = ids ? pendingPrompts.filter(p => !ids.includes(p.id)) : [];
  cancelRequested = false;
  res.json({ success: true });
});

app.get('/monaco.html', (req, res) => {
  const htmlPath = path.join(__dirname, 'monaco.html');
  if (fs.existsSync(htmlPath)) return res.sendFile(htmlPath);
  res.status(404).send('Not found');
});

// ─── Boot ─────────────────────────────────────────────────────────────────────

function getLocalIPs() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter(i => i.family === 'IPv4' && !i.internal)
    .map(i => i.address);
}

server.listen(PORT, async () => {
  console.log(`\n  BridgeCraft Bridge — Running`);
  console.log(`  → http://localhost:${PORT}`);
  getLocalIPs().forEach(ip => console.log(`  → http://${ip}:${PORT}`));

  // Restore persisted workspace
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
      if (config.workspacePath && fs.existsSync(config.workspacePath)) {
        workspacePath = config.workspacePath;
        startWatching(workspacePath);
        fileTree = buildFileTree(workspacePath);
        console.log(`  → Workspace restored: ${workspacePath} (${countFiles(fileTree)} files)`);
      }
    } catch { /* ignore corrupt config */ }
  }

  if (USE_NGROK) {
    if (!NGROK_AUTH_TOKEN) {
      console.error('  ✗ NGROK_AUTH_TOKEN is not set');
      return;
    }
    try {
      const session = await new ngrok.SessionBuilder().authtoken(NGROK_AUTH_TOKEN).connect();
      const listener = await session.httpEndpoint().listen();
      publicUrl = listener.url();
      console.log(`  → Public URL: ${publicUrl}`);
    } catch (err) {
      console.error(`  ✗ ngrok error: ${err.message}`);
    }
  }
});
