const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { CallToolRequestSchema, ListToolsRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const fs = require('fs');
const path = require('path');

// ─── Configuration ────────────────────────────────────────────────────────────

const BRIDGE_URL = process.env.BRIDGE_URL ?? 'http://localhost:3001';
const WORKSPACE_PATH = process.env.WORKSPACE_PATH ?? process.cwd();

// ─── Bridge Communication ─────────────────────────────────────────────────────

async function postToBridge(endpoint, data) {
  const res = await fetch(`${BRIDGE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return res.json();
}

async function getFromBridge(endpoint) {
  const res = await fetch(`${BRIDGE_URL}${endpoint}`);
  return res.json();
}

// ─── Utilities ────────────────────────────────────────────────────────────────

const LANGUAGE_MAP = {
  '.ts': 'typescript', '.tsx': 'typescript',
  '.js': 'javascript', '.jsx': 'javascript',
  '.py': 'python', '.go': 'go', '.rs': 'rust',
  '.java': 'java', '.kt': 'kotlin', '.swift': 'swift',
  '.c': 'c', '.cpp': 'cpp', '.cs': 'csharp',
  '.rb': 'ruby', '.php': 'php',
  '.css': 'css', '.scss': 'scss',
  '.html': 'html', '.xml': 'xml',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml',
  '.md': 'markdown', '.sql': 'sql',
  '.sh': 'shell', '.bash': 'shell',
};

const detectLanguage = (filepath) =>
  LANGUAGE_MAP[path.extname(filepath).toLowerCase()] ?? 'plaintext';

// ─── MCP Server ───────────────────────────────────────────────────────────────

const server = new Server(
  { name: 'agentwatch', version: '1.0.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'agentwatch_notify',
      description: 'Notify the AgentWatch mobile app about agent activity.',
      inputSchema: {
        type: 'object',
        properties: {
          event: { type: 'string', enum: ['prompt_start', 'prompt_complete', 'prompt_error', 'chat_message'] },
          prompt: { type: 'string' },
          result: { type: 'string' },
          error: { type: 'string' },
          role: { type: 'string', enum: ['assistant', 'system'] },
          content: { type: 'string' },
        },
        required: ['event'],
      },
    },
    {
      name: 'agentwatch_stream_file',
      description: 'Sync a file\'s content to the mobile app editor.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Absolute or relative path to the file.' },
          content: { type: 'string', description: 'Optional file content. Reads from disk if omitted.' },
          full_sync: { type: 'boolean' },
        },
        required: ['path'],
      },
    },
    {
      name: 'agentwatch_get_mobile_prompts',
      description: 'Retrieve pending instructions sent from the mobile app.',
      inputSchema: { type: 'object', properties: {} },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async request => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'agentwatch_notify': {
        const isChatMessage = args.event === 'chat_message';
        await postToBridge('/event', {
          type: isChatMessage ? 'chat_message' : 'agent_status',
          data: {
            status: isChatMessage ? undefined : args.event.replace('prompt_', ''),
            prompt: args.prompt,
            result: args.result,
            error: args.error,
            role: args.role ?? 'assistant',
            content: args.content,
            timestamp: Date.now(),
          },
        });
        return { content: [{ type: 'text', text: `AgentWatch notified: ${args.event}` }] };
      }

      case 'agentwatch_stream_file': {
        const filePath = args.path;
        const content = args.content ?? fs.readFileSync(
          path.isAbsolute(filePath) ? filePath : path.join(WORKSPACE_PATH, filePath),
          'utf-8',
        );
        const relPath = path.isAbsolute(filePath)
          ? path.relative(WORKSPACE_PATH, filePath)
          : filePath;

        await postToBridge('/event', {
          type: 'file_update',
          data: { path: relPath, content, language: detectLanguage(relPath), timestamp: Date.now() },
        });
        return { content: [{ type: 'text', text: `Streamed: ${relPath}` }] };
      }

      case 'agentwatch_get_mobile_prompts': {
        const data = await getFromBridge('/prompts/pending');
        if (!data?.prompts?.length) {
          return { content: [{ type: 'text', text: 'No pending mobile prompts.' }] };
        }
        const promptList = data.prompts.map(p => `[MOBILE]: ${p.text}`).join('\n\n');
        await postToBridge('/prompts/clear', { ids: data.prompts.map(p => p.id) });
        return {
          content: [{ type: 'text', text: `Mobile instructions:\n\n${promptList}\n\nExecuting now.` }],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
  }
});

// ─── Boot ─────────────────────────────────────────────────────────────────────

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[AgentWatch] MCP server ready on stdio');
  await postToBridge('/workspace', { path: WORKSPACE_PATH }).catch(() => {
    console.error('[AgentWatch] Warning: Could not reach bridge at', BRIDGE_URL);
  });
}

main().catch(err => {
  console.error('[AgentWatch] Fatal error:', err.message);
  process.exit(1);
});
