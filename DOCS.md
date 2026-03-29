# BridgeCraft Documentation

> **Connect your AI coding assistant to your mobile phone — watch code changes live, send instructions from your phone, and get notified when tasks complete.**

---

## What is BridgeCraft?

BridgeCraft is made up of **3 parts** that work together:

| Part | What it does |
|------|-------------|
| **Mobile App** | Your phone — view live code changes, chat with the AI, send instructions |
| **Bridge** | A local server on your PC that connects the IDE to your phone via WebSocket |
| **MCP Server** | Connects the AI (Antigravity/Claude) to the Bridge so it can notify your phone automatically |

```
[ AI in IDE ] ←→ [ MCP Server ] ←→ [ Bridge (localhost:3001) ] ←→ [ Mobile App ]
```

---

## Quick Start

### Step 1 — Start the Bridge

The Bridge is the core server. Start it first.

```bash
cd src/services/agentwatch/bridge
node index.js
```

You'll see output like:
```
Address → http://localhost:3001
Address → http://192.168.x.x:3001
```

> 📝 Note the **local IP address** (e.g. `192.168.1.10:3001`) — you'll need it on your phone.

---

### Step 2 — Start the MCP Server

The MCP server lets the AI automatically notify your phone.

```bash
cd src/services/agentwatch/mcp
node index.js
```

You'll see:
```
AgentWatch MCP server running on stdio
```

> ⚠️ Keep both the Bridge and MCP terminals **running at all times**.

---

### Step 3 — Connect the Mobile App

1. Open the **BridgeCraft** app on your phone
2. On the **Connect screen**, type your Bridge URL:
   ```
   http://192.168.x.x:3001
   ```
   *(Replace with your PC's IP from Step 1)*
3. Tap **Connect**
4. The top bar should turn **Green** and show **"Ready"** ✅

---

### Step 4 — Register the MCP in Your IDE

So the AI can send automatic notifications to your phone, add this to your Antigravity MCP config:

**File:** `C:\Users\<YourUsername>\.gemini\antigravity\mcp_config.json`

```json
{
  "mcpServers": {
    "agentwatch": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["E:/path/to/BridgeCraft-dev/src/services/agentwatch/mcp/index.js"],
      "env": {
        "BRIDGE_URL": "http://localhost:3001",
        "WORKSPACE_PATH": "E:/path/to/BridgeCraft-dev"
      }
    }
  }
}
```

Then **reload your IDE window** (`Ctrl+Shift+P` → `Developer: Reload Window`).

---

## Mobile App — Tab Guide

Once connected, you have **3 tabs** at the bottom of the screen:

### 📁 Editor Tab
- Shows files from your workspace
- Tap the **☰ menu** to browse the file tree
- When the AI edits a file, it **automatically opens here**
- Full syntax highlighting via Monaco Editor

### 💬 Chat Tab
- See all AI messages and task completions
- Send instructions to the AI directly from your phone — type in the box and tap **→**
- AI task completions appear as green system messages: `✅ Task completed: ...`
- Errors appear as: `❌ Task failed: ...`

### 📝 Changes Tab
- Shows every file the AI has modified
- Tap any file to open it in the Editor tab
- Displays a code preview of each change

---

## How It All Works

### When the AI completes a task:
1. The AI calls `agentwatch_notify` (MCP tool) → sends to Bridge → sent to your phone via WebSocket
2. Your phone receives it and shows the message in the **Chat tab**
3. The top bar status updates to **"Ready"** (green)
4. Haptic vibration confirms success

### When the AI edits a file:
1. The AI calls `agentwatch_stream_file` (MCP tool) → file content sent to Bridge → your phone receives it
2. The file **automatically opens** in the **Editor tab**
3. The file appears in the **Changes tab**

### When you send a message from your phone:
1. Type in the Chat tab → tap send
2. Message is stored in the Bridge
3. The AI picks it up via `agentwatch_get_mobile_prompts` (MCP tool)
4. AI executes your instruction

---

## Environment Variables

### Bridge (`src/services/agentwatch/bridge/index.js`)
| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | Port the bridge listens on |
| `NGROK_AUTH_TOKEN` | *(set in code)* | For remote access via ngrok |

Start with ngrok (for remote/internet access):
```bash
node index.js --ngrok
```

### MCP Server (`src/services/agentwatch/mcp/index.js`)
| Variable | Default | Description |
|----------|---------|-------------|
| `BRIDGE_URL` | `http://localhost:3001` | URL of the bridge server |
| `WORKSPACE_PATH` | `e:\vs-react_native\BridgeCraft-dev` | Your project root path |

---

## Troubleshooting

### Phone shows "Disconnected"
- Make sure the **Bridge is running** (`node index.js` in the bridge folder)
- Ensure your phone and PC are on the **same Wi-Fi network**
- Double-check the IP address — run `ipconfig` on your PC and look for **IPv4 Address**

### Not receiving notifications on phone
- Make sure the **MCP server is running**
- Reload your IDE window after editing `mcp_config.json`
- Check the Bridge is reachable: open `http://localhost:3001/health` in a browser

### Files not showing in Editor tab
- The file must be sent via `agentwatch_stream_file` (agent-pushed files auto-open)
- Manually browse files using the **☰ sidebar menu**

### Bridge port already in use
```bash
# Find process using port 3001
netstat -ano | findstr 3001
# Kill it
taskkill /PID <pid> /F
```

---

## Running the Mobile App

```bash
# Install dependencies
npm install

# Start Metro bundler
npm start -- --reset-cache

# Run on Android
npm run android

# Run on iOS
npm run ios
```

---

## Project Structure

```
BridgeCraft-dev/
├── src/
│   ├── screens/agentWatch/
│   │   ├── AgentWatchScreen.tsx   # Main mobile UI
│   │   └── ConnectScreen.tsx      # Connection setup screen
│   ├── hooks/
│   │   └── useAgentWatch.ts       # WebSocket logic & state
│   ├── services/agentwatch/
│   │   ├── bridge/
│   │   │   └── index.js           # Bridge server (run this!)
│   │   └── mcp/
│   │       └── index.js           # MCP server (run this!)
│   ├── components/agentWatch/     # Reusable UI components
│   ├── types/agentWatch.ts        # TypeScript types
│   └── utils/agentWatch.ts        # Helper functions
├── index.js                       # React Native entry point
└── DOCS.md                        # This file
```

---

*Built with ❤️ using React Native, Node.js, and the Model Context Protocol.*
