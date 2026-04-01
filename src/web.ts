#!/usr/bin/env node

/**
 * Web frontend for testing the Puppet Enterprise MCP server.
 *
 * Spawns the MCP server as a child process, connects via StdioClientTransport,
 * and serves a single-page web UI for browsing and invoking tools.
 *
 * Usage:
 *   npm run web          # dev mode (tsx)
 *   npm run build && node dist/web.js   # production
 *
 * Environment:
 *   PORT           – HTTP port (default 3000)
 *   PUPPET_HOST    – passed through to MCP server
 *   PUPPET_TOKEN   – passed through to MCP server
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── MCP Client ───────────────────────────────────────────────────────

let mcpClient: Client;
let currentPuppetHost = process.env.PUPPET_HOST || "";
let currentPuppetToken = process.env.PUPPET_TOKEN || "";

async function initMcpClient() {
  // Close existing client if reconnecting
  if (mcpClient) {
    try { await mcpClient.close(); } catch { /* ignore */ }
  }
  const serverScript = path.join(__dirname, "..", "dist", "index.js");
  const transport = new StdioClientTransport({
    command: "node",
    args: [serverScript],
    env: {
      ...process.env,
      PUPPET_HOST: currentPuppetHost,
      PUPPET_TOKEN: currentPuppetToken,
    } as Record<string, string>,
    stderr: "inherit",
  });
  mcpClient = new Client({ name: "puppet-web-ui", version: "1.0.0" });
  await mcpClient.connect(transport);
  console.error(`MCP client connected (host: ${currentPuppetHost})`);
}

// ── HTTP helpers ─────────────────────────────────────────────────────

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString()));
    req.on("error", reject);
  });
}

function jsonResponse(res: http.ServerResponse, status: number, data: unknown) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

// ── HTML ─────────────────────────────────────────────────────────────

const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Puppet MCP – Test Console</title>
<style>
  :root {
    --bg: #0d1117; --surface: #161b22; --border: #30363d;
    --text: #e6edf3; --muted: #8b949e; --accent: #58a6ff;
    --accent-hover: #79c0ff; --green: #3fb950; --red: #f85149;
    --orange: #d29922; --radius: 8px;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif;
         background: var(--bg); color: var(--text); height: 100vh; display: flex; flex-direction: column; }
  a { color: var(--accent); }

  /* ── Header ── */
  header { background: var(--surface); border-bottom: 1px solid var(--border);
           padding: 12px 20px; display: flex; align-items: center; gap: 16px; flex-shrink: 0; }
  header h1 { font-size: 16px; font-weight: 600; white-space: nowrap; }
  header .badge { font-size: 11px; padding: 2px 8px; border-radius: 12px;
                  background: var(--accent); color: #000; font-weight: 600; }
  header .status { margin-left: auto; font-size: 12px; color: var(--muted); }
  header .status.ok { color: var(--green); }
  header .status.err { color: var(--red); }

  /* ── Config bar ── */
  .config-bar { background: var(--surface); border-bottom: 1px solid var(--border);
                 padding: 10px 20px; display: flex; align-items: center; gap: 12px; flex-shrink: 0; flex-wrap: wrap; }
  .config-bar label { font-size: 12px; font-weight: 600; color: var(--muted); white-space: nowrap; }
  .config-bar input[type="text"], .config-bar input[type="password"] {
    padding: 6px 10px; background: var(--bg); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--text); font-size: 13px;
    font-family: 'SFMono-Regular', Consolas, monospace; outline: none; }
  .config-bar input:focus { border-color: var(--accent); }
  .config-bar .host-input { width: 280px; }
  .config-bar .token-input { width: 320px; }
  .config-bar .btn-connect { padding: 6px 16px; border: none; border-radius: var(--radius);
    font-size: 12px; font-weight: 600; cursor: pointer; background: var(--green); color: #000; transition: opacity 0.15s; }
  .config-bar .btn-connect:hover { opacity: 0.85; }
  .config-bar .btn-connect:disabled { opacity: 0.5; cursor: not-allowed; }
  .config-bar .conn-status { font-size: 11px; color: var(--muted); }
  .config-bar .conn-status.ok { color: var(--green); }
  .config-bar .conn-status.err { color: var(--red); }

  /* ── Layout ── */
  .container { display: flex; flex: 1; overflow: hidden; }

  /* ── Sidebar ── */
  .sidebar { width: 320px; min-width: 260px; background: var(--surface);
             border-right: 1px solid var(--border); display: flex; flex-direction: column; flex-shrink: 0; }
  .search-box { padding: 12px; border-bottom: 1px solid var(--border); }
  .search-box input { width: 100%; padding: 8px 12px; background: var(--bg); border: 1px solid var(--border);
                       border-radius: var(--radius); color: var(--text); font-size: 13px; outline: none; }
  .search-box input:focus { border-color: var(--accent); }
  .search-box input::placeholder { color: var(--muted); }
  .tool-list { flex: 1; overflow-y: auto; padding: 8px 0; }
  .tool-group-label { font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px;
                       color: var(--muted); padding: 12px 16px 4px; }
  .tool-item { padding: 8px 16px; cursor: pointer; border-left: 3px solid transparent; transition: all 0.15s; }
  .tool-item:hover { background: rgba(88,166,255,0.06); }
  .tool-item.active { background: rgba(88,166,255,0.1); border-left-color: var(--accent); }
  .tool-item .name { font-size: 13px; font-weight: 500; font-family: 'SFMono-Regular', Consolas, monospace; }
  .tool-item .desc { font-size: 11px; color: var(--muted); margin-top: 2px;
                      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* ── Main area ── */
  .main { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
  .main-empty { flex: 1; display: flex; align-items: center; justify-content: center;
                 color: var(--muted); font-size: 14px; }

  /* ── Tool detail ── */
  .tool-detail { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
  .tool-header { padding: 20px 24px 0; flex-shrink: 0; }
  .tool-header h2 { font-size: 18px; font-weight: 600; font-family: 'SFMono-Regular', Consolas, monospace; }
  .tool-header p { font-size: 13px; color: var(--muted); margin-top: 4px; }

  /* ── Form + Result split ── */
  .tool-body { flex: 1; display: flex; overflow: hidden; padding: 16px 24px; gap: 20px; }
  .form-panel { flex: 1; overflow-y: auto; display: flex; flex-direction: column; min-width: 0; }
  .result-panel { flex: 1; display: flex; flex-direction: column; min-width: 0; }

  .form-panel h3, .result-panel h3 { font-size: 11px; font-weight: 600; text-transform: uppercase;
    letter-spacing: 0.5px; color: var(--muted); margin-bottom: 12px; flex-shrink: 0; }

  /* ── Form fields ── */
  .field { margin-bottom: 14px; }
  .field label { display: block; font-size: 12px; font-weight: 500; margin-bottom: 4px;
                  font-family: 'SFMono-Regular', Consolas, monospace; }
  .field label .req { color: var(--red); margin-left: 2px; }
  .field label .type-badge { font-size: 10px; color: var(--muted); font-weight: 400; margin-left: 6px; }
  .field .hint { font-size: 11px; color: var(--muted); margin-bottom: 4px; }
  .field input[type="text"], .field input[type="number"], .field textarea {
    width: 100%; padding: 8px 10px; background: var(--bg); border: 1px solid var(--border);
    border-radius: var(--radius); color: var(--text); font-size: 13px;
    font-family: 'SFMono-Regular', Consolas, monospace; outline: none; }
  .field input:focus, .field textarea:focus { border-color: var(--accent); }
  .field textarea { min-height: 72px; resize: vertical; }
  .field .checkbox-row { display: flex; align-items: center; gap: 8px; }
  .field input[type="checkbox"] { accent-color: var(--accent); width: 16px; height: 16px; }
  .no-params { font-size: 13px; color: var(--muted); font-style: italic; }

  /* ── Buttons ── */
  .btn-row { margin-top: auto; padding-top: 14px; display: flex; gap: 8px; flex-shrink: 0; }
  .btn { padding: 8px 20px; border: none; border-radius: var(--radius); font-size: 13px;
          font-weight: 600; cursor: pointer; transition: all 0.15s; }
  .btn-primary { background: var(--accent); color: #000; }
  .btn-primary:hover { background: var(--accent-hover); }
  .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-secondary { background: var(--surface); color: var(--text); border: 1px solid var(--border); }
  .btn-secondary:hover { border-color: var(--muted); }

  /* ── Result ── */
  .result-area { flex: 1; overflow: auto; background: var(--bg); border: 1px solid var(--border);
                  border-radius: var(--radius); padding: 12px; font-size: 12px;
                  font-family: 'SFMono-Regular', Consolas, monospace; line-height: 1.5; white-space: pre-wrap;
                  word-break: break-word; }
  .result-area.empty { color: var(--muted); display: flex; align-items: center; justify-content: center; }
  .result-meta { font-size: 11px; color: var(--muted); margin-top: 8px; flex-shrink: 0; }

  /* ── Spinner ── */
  .spinner { display: inline-block; width: 14px; height: 14px; border: 2px solid var(--border);
              border-top-color: var(--accent); border-radius: 50%; animation: spin 0.6s linear infinite;
              vertical-align: middle; margin-right: 6px; }
  @keyframes spin { to { transform: rotate(360deg); } }

  /* ── JSON syntax highlighting ── */
  .json-key { color: var(--accent); }
  .json-str { color: var(--green); }
  .json-num { color: var(--orange); }
  .json-bool { color: var(--orange); }
  .json-null { color: var(--muted); }

  /* ── Tab bar ── */
  .tab-bar { background: var(--surface); border-bottom: 1px solid var(--border);
             padding: 0 20px; display: flex; gap: 0; flex-shrink: 0; }
  .tab-btn { padding: 10px 20px; font-size: 13px; font-weight: 600; color: var(--muted);
             background: none; border: none; border-bottom: 2px solid transparent;
             cursor: pointer; transition: all 0.15s; white-space: nowrap; }
  .tab-btn:hover { color: var(--text); background: rgba(88,166,255,0.04); }
  .tab-btn.active { color: var(--accent); border-bottom-color: var(--accent); }
  .tab-content { display: none; flex: 1; overflow: hidden; min-height: 0; }
  .tab-content.active { display: flex; flex-direction: column; flex: 1; overflow: hidden; min-height: 0; }

  /* ── Setup guide ── */
  .guide-wrap { flex: 1; overflow-y: auto; padding: 32px 48px 64px; max-width: 960px; }
  .guide-wrap h2 { font-size: 22px; font-weight: 700; margin: 0 0 8px; }
  .guide-wrap h3 { font-size: 16px; font-weight: 600; margin: 28px 0 10px; color: var(--accent); }
  .guide-wrap h4 { font-size: 14px; font-weight: 600; margin: 20px 0 8px; }
  .guide-wrap p, .guide-wrap li { font-size: 14px; line-height: 1.7; color: var(--text); }
  .guide-wrap p { margin: 0 0 12px; }
  .guide-wrap ul, .guide-wrap ol { margin: 0 0 12px; padding-left: 24px; }
  .guide-wrap li { margin-bottom: 4px; }
  .guide-wrap code { font-family: 'SFMono-Regular', Consolas, monospace; font-size: 12px;
                     background: var(--bg); border: 1px solid var(--border); border-radius: 4px;
                     padding: 2px 6px; }
  .guide-wrap pre { background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius);
                    padding: 16px; margin: 0 0 16px; overflow-x: auto; }
  .guide-wrap pre code { border: none; padding: 0; font-size: 12px; line-height: 1.6; color: var(--text); }
  .guide-wrap .callout { background: rgba(88,166,255,0.08); border-left: 3px solid var(--accent);
                          padding: 12px 16px; margin: 0 0 16px; border-radius: 0 var(--radius) var(--radius) 0; }
  .guide-wrap .callout p { margin: 0; font-size: 13px; }
  .guide-wrap .callout strong { color: var(--accent); }
  .guide-wrap .warn { background: rgba(210,153,34,0.08); border-left-color: var(--orange); }
  .guide-wrap .warn strong { color: var(--orange); }
  .guide-wrap .client-card { background: var(--surface); border: 1px solid var(--border);
                              border-radius: var(--radius); padding: 20px; margin: 0 0 16px; }
  .guide-wrap .client-card h4 { margin-top: 0; }
  .guide-wrap hr { border: none; border-top: 1px solid var(--border); margin: 32px 0; }

  /* ── Scrollbar ── */
  ::-webkit-scrollbar { width: 8px; height: 8px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }
  ::-webkit-scrollbar-thumb:hover { background: var(--muted); }
</style>
</head>
<body>

<header>
  <h1>Puppet MCP</h1>
  <span class="badge">Test Console</span>
  <span class="status" id="status">Connecting…</span>
</header>

<div class="tab-bar">
  <button class="tab-btn active" data-tab="tools">Tools</button>
  <button class="tab-btn" data-tab="guide">Setup Guide</button>
</div>

<div class="tab-content active" id="tab-tools">
  <div class="config-bar">
    <label>PUPPET_HOST</label>
    <input type="text" id="cfg-host" class="host-input" placeholder="pe-server.example.com">
    <label>PUPPET_TOKEN</label>
    <input type="password" id="cfg-token" class="token-input" placeholder="API token">
    <button class="btn-connect" id="btn-connect">Connect</button>
    <span class="conn-status" id="conn-status"></span>
  </div>

  <div class="container">
    <div class="sidebar">
      <div class="search-box">
        <input type="text" id="search" placeholder="Search tools…" autocomplete="off">
      </div>
      <div class="tool-list" id="tool-list"></div>
    </div>
    <div class="main" id="main">
      <div class="main-empty">Select a tool from the sidebar to get started</div>
    </div>
  </div>
</div>

<div class="tab-content" id="tab-guide" style="overflow-y:auto;">
  <div class="guide-wrap">
    <h2>Puppet MCP Server – Setup Guide</h2>
    <p>This guide covers how to install, configure, and connect the Puppet Enterprise MCP server to your favorite AI-powered development tools.</p>

    <hr>

    <h3>1. Prerequisites</h3>
    <ul>
      <li><strong>Node.js 18+</strong> installed on your machine</li>
      <li>A running <strong>Puppet Enterprise</strong> instance (PE 2021.7+)</li>
      <li>A PE <strong>API token</strong> with appropriate permissions (see <em>Generating a PE Token</em> below)</li>
      <li>Network access from your machine to the PE server on ports <code>4433</code>, <code>8081</code>, <code>8143</code>, <code>8170</code></li>
    </ul>

    <h3>2. Installation</h3>
    <pre><code># Clone the repository
git clone https://github.com/your-org/puppet-mcp.git
cd puppet-mcp

# Install dependencies
npm install

# Build the project
npm run build</code></pre>

    <h3>3. Generating a PE API Token</h3>
    <p>You need a Puppet Enterprise RBAC token to authenticate API requests. Generate one using the PE console or the CLI:</p>
    <pre><code># From the PE primary server:
puppet-access login --lifetime 1y

# Or via the RBAC API:
curl -s -k https://&lt;PE_HOST&gt;:4433/rbac-api/v1/auth/token \\
  -X POST \\
  -H "Content-Type: application/json" \\
  -d '{"login": "admin", "password": "your-password", "lifetime": "1y"}' \\
  | jq -r '.token'</code></pre>
    <div class="callout warn">
      <p><strong>Security note:</strong> Treat your PE token like a password. Never commit it to version control. Use environment variables or a secrets manager.</p>
    </div>

    <h3>4. Running the MCP Server</h3>

    <h4>Option A: Stdio Mode (for MCP clients)</h4>
    <p>Most MCP clients (Claude Desktop, VS Code, Cursor) launch the server automatically via stdio. You only need to configure the client (see sections below).</p>

    <h4>Option B: Web Console (this UI)</h4>
    <pre><code># Development mode (hot reload)
PUPPET_HOST=pe-server.example.com PUPPET_TOKEN=your-token npm run web

# Production mode
npm run build
PUPPET_HOST=pe-server.example.com PUPPET_TOKEN=your-token node dist/web.js</code></pre>
    <p>Then open <code>http://localhost:3000</code> in your browser. You can also configure the host and token using the connection bar on the <strong>Tools</strong> tab.</p>

    <h4>Option C: Docker</h4>
    <pre><code>docker build -t puppet-mcp .
docker run -it --rm \\
  -e PUPPET_HOST=pe-server.example.com \\
  -e PUPPET_TOKEN=your-token \\
  -p 3000:3000 \\
  puppet-mcp</code></pre>

    <h4>Windows Users</h4>
    <p>Edit <code>start-server.bat</code> with your host and token, then double-click to launch. Use <code>stop-server.bat</code> to shut down.</p>

    <hr>

    <h3>5. Connecting to MCP Clients</h3>
    <p>The Puppet MCP server uses the standard <strong>Model Context Protocol</strong> over stdio, so it works with any MCP-compatible client. Below are setup instructions for the most common tools.</p>

    <div class="client-card">
      <h4>Claude Desktop</h4>
      <p>Add the following to your Claude Desktop configuration file:</p>
      <ul>
        <li><strong>macOS:</strong> <code>~/Library/Application Support/Claude/claude_desktop_config.json</code></li>
        <li><strong>Windows:</strong> <code>%APPDATA%\\Claude\\claude_desktop_config.json</code></li>
      </ul>
      <pre><code>{
  "mcpServers": {
    "puppet": {
      "command": "node",
      "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
      "env": {
        "PUPPET_HOST": "pe-server.example.com",
        "PUPPET_TOKEN": "your-token-here"
      }
    }
  }
}</code></pre>
      <p>Restart Claude Desktop after saving. You should see the Puppet tools available in the tools menu.</p>
    </div>

    <div class="client-card">
      <h4>Claude Code (CLI)</h4>
      <p>Add the server to your project or global configuration:</p>
      <pre><code># Add to current project
claude mcp add puppet -- node /absolute/path/to/puppet-mcp/dist/index.js

# Or add globally
claude mcp add --scope user puppet -- node /absolute/path/to/puppet-mcp/dist/index.js</code></pre>
      <p>Set the required environment variables before launching Claude Code, or configure them in your <code>.claude/settings.json</code>:</p>
      <pre><code>{
  "env": {
    "PUPPET_HOST": "pe-server.example.com",
    "PUPPET_TOKEN": "your-token-here"
  }
}</code></pre>
    </div>

    <div class="client-card">
      <h4>VS Code – Copilot (Built-in MCP Support)</h4>
      <p>VS Code 1.99+ has native MCP support via GitHub Copilot. Add to your workspace <code>.vscode/settings.json</code>:</p>
      <pre><code>{
  "mcp": {
    "servers": {
      "puppet": {
        "command": "node",
        "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
        "env": {
          "PUPPET_HOST": "pe-server.example.com",
          "PUPPET_TOKEN": "your-token-here"
        }
      }
    }
  }
}</code></pre>
      <p>Alternatively, create an <code>.vscode/mcp.json</code> file in your workspace:</p>
      <pre><code>{
  "servers": {
    "puppet": {
      "command": "node",
      "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
      "env": {
        "PUPPET_HOST": "pe-server.example.com",
        "PUPPET_TOKEN": "your-token-here"
      }
    }
  }
}</code></pre>
      <p>Open the Copilot chat panel and the Puppet tools will be available as agent tools.</p>
    </div>

    <div class="client-card">
      <h4>VS Code – Continue Extension</h4>
      <p>If you use the <a href="https://continue.dev" target="_blank">Continue</a> extension, add to your <code>~/.continue/config.yaml</code>:</p>
      <pre><code>mcpServers:
  - name: puppet
    command: node
    args:
      - /absolute/path/to/puppet-mcp/dist/index.js
    env:
      PUPPET_HOST: pe-server.example.com
      PUPPET_TOKEN: your-token-here</code></pre>
      <p>Reload VS Code and the Puppet tools will appear in the Continue sidebar.</p>
    </div>

    <div class="client-card">
      <h4>VS Code – Cline Extension</h4>
      <p>In <a href="https://github.com/cline/cline" target="_blank">Cline</a>, open settings and navigate to <strong>MCP Servers</strong>. Click <strong>"Configure MCP Servers"</strong> which opens <code>cline_mcp_settings.json</code>:</p>
      <pre><code>{
  "mcpServers": {
    "puppet": {
      "command": "node",
      "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
      "env": {
        "PUPPET_HOST": "pe-server.example.com",
        "PUPPET_TOKEN": "your-token-here"
      }
    }
  }
}</code></pre>
      <p>Cline will automatically detect and list the available Puppet tools.</p>
    </div>

    <div class="client-card">
      <h4>Cursor</h4>
      <p>Open Cursor Settings (<code>Ctrl+Shift+J</code> / <code>Cmd+Shift+J</code>) and go to <strong>Features &gt; MCP Servers</strong>. Click <strong>"Add new MCP server"</strong> and enter:</p>
      <ul>
        <li><strong>Name:</strong> <code>puppet</code></li>
        <li><strong>Type:</strong> <code>stdio</code></li>
        <li><strong>Command:</strong> <code>node /absolute/path/to/puppet-mcp/dist/index.js</code></li>
      </ul>
      <p>Alternatively, create a <code>.cursor/mcp.json</code> file in your project root:</p>
      <pre><code>{
  "mcpServers": {
    "puppet": {
      "command": "node",
      "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
      "env": {
        "PUPPET_HOST": "pe-server.example.com",
        "PUPPET_TOKEN": "your-token-here"
      }
    }
  }
}</code></pre>
      <p>Restart Cursor. The Puppet tools will appear when you use Agent mode in the Composer.</p>
    </div>

    <div class="client-card">
      <h4>Windsurf (Codeium)</h4>
      <p>Open Windsurf Settings and navigate to <strong>Cascade &gt; MCP Servers</strong>. Add the server in <code>~/.codeium/windsurf/mcp_config.json</code>:</p>
      <pre><code>{
  "mcpServers": {
    "puppet": {
      "command": "node",
      "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
      "env": {
        "PUPPET_HOST": "pe-server.example.com",
        "PUPPET_TOKEN": "your-token-here"
      }
    }
  }
}</code></pre>
    </div>

    <div class="client-card">
      <h4>Zed Editor</h4>
      <p>Add to your Zed settings (<code>~/.config/zed/settings.json</code> on Linux/macOS):</p>
      <pre><code>{
  "context_servers": {
    "puppet": {
      "command": {
        "path": "node",
        "args": ["/absolute/path/to/puppet-mcp/dist/index.js"],
        "env": {
          "PUPPET_HOST": "pe-server.example.com",
          "PUPPET_TOKEN": "your-token-here"
        }
      }
    }
  }
}</code></pre>
    </div>

    <hr>

    <h3>6. Environment Variables</h3>
    <table style="width:100%; font-size:13px; border-collapse:collapse; margin-bottom:16px;">
      <thead>
        <tr style="border-bottom:1px solid var(--border); text-align:left;">
          <th style="padding:8px 12px;">Variable</th>
          <th style="padding:8px 12px;">Required</th>
          <th style="padding:8px 12px;">Description</th>
        </tr>
      </thead>
      <tbody>
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:8px 12px;"><code>PUPPET_HOST</code></td>
          <td style="padding:8px 12px;">Yes</td>
          <td style="padding:8px 12px;">Hostname of your PE primary server (e.g., <code>pe.example.com</code>)</td>
        </tr>
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:8px 12px;"><code>PUPPET_TOKEN</code></td>
          <td style="padding:8px 12px;">Yes</td>
          <td style="padding:8px 12px;">RBAC API token for authentication</td>
        </tr>
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:8px 12px;"><code>PUPPET_CA_CERT</code></td>
          <td style="padding:8px 12px;">No</td>
          <td style="padding:8px 12px;">Path to PE CA certificate file (for custom CAs)</td>
        </tr>
        <tr style="border-bottom:1px solid var(--border);">
          <td style="padding:8px 12px;"><code>PUPPET_TLS_VERIFY</code></td>
          <td style="padding:8px 12px;">No</td>
          <td style="padding:8px 12px;">Set to <code>false</code> to disable TLS verification (dev only)</td>
        </tr>
        <tr>
          <td style="padding:8px 12px;"><code>PORT</code></td>
          <td style="padding:8px 12px;">No</td>
          <td style="padding:8px 12px;">Web console port (default: <code>3000</code>)</td>
        </tr>
      </tbody>
    </table>

    <h3>7. Troubleshooting</h3>
    <h4>Connection refused / timeout</h4>
    <p>Ensure your machine can reach the PE server on the required ports. Test with:</p>
    <pre><code>curl -sk https://&lt;PE_HOST&gt;:8143/orchestrator/v1/command 2>&1 | head -5</code></pre>

    <h4>Certificate errors</h4>
    <p>If your PE server uses a self-signed or internal CA certificate, either:</p>
    <ul>
      <li>Set <code>PUPPET_CA_CERT</code> to the path of your CA cert file, or</li>
      <li>Set <code>PUPPET_TLS_VERIFY=false</code> (development environments only)</li>
    </ul>

    <h4>Authentication errors (401/403)</h4>
    <p>Verify your token is valid and not expired:</p>
    <pre><code>curl -sk https://&lt;PE_HOST&gt;:4433/rbac-api/v1/users/current \\
  -H "X-Authentication: &lt;YOUR_TOKEN&gt;"</code></pre>
    <p>If expired, generate a new token using the steps in section 3.</p>

    <h4>MCP client cannot find the server</h4>
    <ul>
      <li>Use <strong>absolute paths</strong> in your configuration (not relative paths like <code>./dist/index.js</code>)</li>
      <li>Ensure you have run <code>npm run build</code> so that <code>dist/index.js</code> exists</li>
      <li>Check that Node.js is in your system PATH</li>
    </ul>

    <h4>Tools not appearing in your MCP client</h4>
    <ul>
      <li>Restart the MCP client after adding the server configuration</li>
      <li>Check the client's logs for MCP connection errors</li>
      <li>Ensure <code>PUPPET_HOST</code> and <code>PUPPET_TOKEN</code> environment variables are set correctly</li>
    </ul>

    <hr>

    <h3>8. Available Tools (60+)</h3>
    <p>The MCP server exposes tools across these Puppet Enterprise services:</p>
    <ul>
      <li><strong>Orchestrator</strong> – Run Puppet, execute tasks and plans, manage jobs, check inventory</li>
      <li><strong>Node Classifier</strong> – Manage node groups, classify nodes, list classes and environments</li>
      <li><strong>RBAC</strong> – Manage users, roles, groups, permissions, and generate tokens</li>
      <li><strong>Code Manager</strong> – Deploy code and check deployment status</li>
      <li><strong>PuppetDB</strong> – Query nodes, facts, reports, resources, and catalogs</li>
      <li><strong>Status</strong> – Check health of PE, Orchestrator, Puppet Server, and PuppetDB</li>
    </ul>
    <p>Switch to the <strong>Tools</strong> tab to browse and test all available tools interactively.</p>
  </div>
</div>

<script>
const TOOL_CATEGORIES = {
  puppet_run: 'Orchestrator', run_task: 'Orchestrator', run_plan: 'Orchestrator',
  stop_job: 'Orchestrator', stop_plan: 'Orchestrator',
  list_jobs: 'Orchestrator – Jobs', get_job: 'Orchestrator – Jobs',
  get_job_nodes: 'Orchestrator – Jobs', get_job_report: 'Orchestrator – Jobs',
  get_job_events: 'Orchestrator – Jobs',
  list_plan_jobs: 'Orchestrator – Plans', get_plan_job: 'Orchestrator – Plans',
  get_plan_job_events: 'Orchestrator – Plans',
  list_tasks: 'Orchestrator – Tasks', get_task: 'Orchestrator – Tasks',
  list_plans: 'Orchestrator – Plans', get_plan: 'Orchestrator – Plans',
  list_scheduled_jobs: 'Orchestrator – Scheduling', delete_scheduled_job: 'Orchestrator – Scheduling',
  check_inventory: 'Orchestrator', get_usage: 'Orchestrator',
  list_node_groups: 'Node Classifier', get_node_group: 'Node Classifier',
  create_node_group: 'Node Classifier', update_node_group: 'Node Classifier',
  delete_node_group: 'Node Classifier', classify_node: 'Node Classifier',
  list_classes: 'Node Classifier', list_environments: 'Node Classifier',
  get_node_check_ins: 'Node Classifier', update_classes: 'Node Classifier',
  unpin_nodes: 'Node Classifier',
  list_users: 'RBAC – Users', get_user: 'RBAC – Users', get_current_user: 'RBAC – Users',
  create_user: 'RBAC – Users', update_user: 'RBAC – Users', delete_user: 'RBAC – Users',
  revoke_user: 'RBAC – Users', reinstate_user: 'RBAC – Users',
  list_roles: 'RBAC – Roles', get_role: 'RBAC – Roles', create_role: 'RBAC – Roles',
  list_user_groups: 'RBAC – Groups', list_permissions: 'RBAC – Permissions',
  generate_token: 'RBAC – Auth',
  deploy_code: 'Code Manager', get_deploy_status: 'Code Manager',
  puppetdb_query: 'PuppetDB', list_nodes: 'PuppetDB', get_node: 'PuppetDB',
  get_node_facts: 'PuppetDB', list_facts: 'PuppetDB', list_reports: 'PuppetDB',
  list_catalogs: 'PuppetDB', get_resources: 'PuppetDB', list_fact_names: 'PuppetDB',
  list_pdb_environments: 'PuppetDB', get_inventory: 'PuppetDB',
  get_pe_status: 'Status', get_orchestrator_status: 'Status',
  get_puppet_server_status: 'Status', get_puppetdb_status: 'Status',
};

let allTools = [];
let selectedTool = null;

// ── Fetch tools ──────────────────────────────────────────────────

async function loadTools() {
  try {
    const res = await fetch('/api/tools');
    allTools = await res.json();
    document.getElementById('status').textContent = allTools.length + ' tools loaded';
    document.getElementById('status').className = 'status ok';
    renderToolList('');
  } catch (e) {
    document.getElementById('status').textContent = 'Connection failed';
    document.getElementById('status').className = 'status err';
  }
}

// ── Render sidebar ───────────────────────────────────────────────

function renderToolList(filter) {
  const list = document.getElementById('tool-list');
  const lowerFilter = filter.toLowerCase();
  const filtered = allTools.filter(t =>
    t.name.toLowerCase().includes(lowerFilter) ||
    (t.description || '').toLowerCase().includes(lowerFilter)
  );

  // Group by category
  const groups = new Map();
  for (const t of filtered) {
    const cat = TOOL_CATEGORIES[t.name] || 'Other';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(t);
  }

  let html = '';
  for (const [cat, tools] of groups) {
    html += '<div class="tool-group-label">' + esc(cat) + '</div>';
    for (const t of tools) {
      const active = selectedTool && selectedTool.name === t.name ? ' active' : '';
      html += '<div class="tool-item' + active + '" data-name="' + esc(t.name) + '">'
        + '<div class="name">' + esc(t.name) + '</div>'
        + '<div class="desc">' + esc(t.description || '') + '</div>'
        + '</div>';
    }
  }
  list.innerHTML = html || '<div style="padding:16px;color:var(--muted)">No tools match</div>';

  list.querySelectorAll('.tool-item').forEach(el => {
    el.addEventListener('click', () => {
      const tool = allTools.find(t => t.name === el.dataset.name);
      if (tool) selectTool(tool);
    });
  });
}

// ── Select tool ──────────────────────────────────────────────────

function selectTool(tool) {
  selectedTool = tool;
  renderToolList(document.getElementById('search').value);
  renderToolDetail(tool);
}

function renderToolDetail(tool) {
  const main = document.getElementById('main');
  const schema = tool.inputSchema || {};
  const props = schema.properties || {};
  const required = new Set(schema.required || []);
  const entries = Object.entries(props);

  let formHtml = '';
  if (entries.length === 0) {
    formHtml = '<div class="no-params">No parameters required</div>';
  } else {
    for (const [key, prop] of entries) {
      formHtml += renderField(key, prop, required.has(key));
    }
  }

  main.innerHTML =
    '<div class="tool-detail">'
    + '<div class="tool-header">'
    +   '<h2>' + esc(tool.name) + '</h2>'
    +   '<p>' + esc(tool.description || '') + '</p>'
    + '</div>'
    + '<div class="tool-body">'
    +   '<div class="form-panel">'
    +     '<h3>Parameters</h3>'
    +     '<form id="tool-form">' + formHtml + '</form>'
    +     '<div class="btn-row">'
    +       '<button class="btn btn-primary" id="btn-call">Call Tool</button>'
    +       '<button class="btn btn-secondary" id="btn-clear" type="button">Clear</button>'
    +     '</div>'
    +   '</div>'
    +   '<div class="result-panel">'
    +     '<h3>Result</h3>'
    +     '<div class="result-area empty" id="result">Response will appear here</div>'
    +     '<div class="result-meta" id="result-meta"></div>'
    +   '</div>'
    + '</div>'
    + '</div>';

  document.getElementById('btn-call').addEventListener('click', (e) => { e.preventDefault(); callTool(tool); });
  document.getElementById('btn-clear').addEventListener('click', () => {
    document.getElementById('tool-form').reset();
    const r = document.getElementById('result');
    r.className = 'result-area empty';
    r.textContent = 'Response will appear here';
    document.getElementById('result-meta').textContent = '';
  });
}

function renderField(key, prop, isRequired) {
  const type = prop.type || 'string';
  const desc = prop.description || '';
  const reqMark = isRequired ? '<span class="req">*</span>' : '';
  const typeBadge = '<span class="type-badge">' + esc(type) + '</span>';
  let input = '';

  if (type === 'boolean') {
    input = '<div class="checkbox-row"><input type="checkbox" id="f-' + esc(key) + '" data-key="' + esc(key) + '" data-type="boolean">'
      + '<label for="f-' + esc(key) + '" style="margin:0">' + esc(desc) + '</label></div>';
    return '<div class="field">'
      + '<label>' + esc(key) + reqMark + typeBadge + '</label>'
      + input + '</div>';
  }

  if (type === 'number' || type === 'integer') {
    input = '<input type="number" id="f-' + esc(key) + '" data-key="' + esc(key) + '" data-type="number" placeholder="' + esc(desc) + '">';
  } else if (type === 'object' || type === 'array') {
    const placeholder = type === 'array' ? '[]' : '{}';
    input = '<textarea id="f-' + esc(key) + '" data-key="' + esc(key) + '" data-type="' + type + '" placeholder="' + esc(desc || placeholder) + '"></textarea>';
  } else {
    input = '<input type="text" id="f-' + esc(key) + '" data-key="' + esc(key) + '" data-type="string" placeholder="' + esc(desc) + '">';
  }

  let hint = desc ? '<div class="hint">' + esc(desc) + '</div>' : '';
  return '<div class="field"><label>' + esc(key) + reqMark + typeBadge + '</label>' + hint + input + '</div>';
}

// ── Call tool ────────────────────────────────────────────────────

async function callTool(tool) {
  const btn = document.getElementById('btn-call');
  const resultEl = document.getElementById('result');
  const metaEl = document.getElementById('result-meta');

  // Gather arguments
  const args = {};
  const form = document.getElementById('tool-form');
  const inputs = form.querySelectorAll('[data-key]');
  for (const inp of inputs) {
    const key = inp.dataset.key;
    const type = inp.dataset.type;
    if (type === 'boolean') {
      if (inp.checked) args[key] = true;
    } else if (type === 'number') {
      if (inp.value !== '') args[key] = Number(inp.value);
    } else if (type === 'object' || type === 'array') {
      const v = inp.value.trim();
      if (v) {
        try { args[key] = JSON.parse(v); }
        catch { resultEl.className = 'result-area'; resultEl.innerHTML = '<span style="color:var(--red)">Invalid JSON in field: ' + esc(key) + '</span>'; return; }
      }
    } else {
      if (inp.value !== '') args[key] = inp.value;
    }
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Calling…';
  resultEl.className = 'result-area empty';
  resultEl.textContent = 'Loading…';
  metaEl.textContent = '';

  const start = performance.now();
  try {
    const res = await fetch('/api/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: tool.name, arguments: args }),
    });
    const data = await res.json();
    const elapsed = ((performance.now() - start) / 1000).toFixed(2);

    resultEl.className = 'result-area';
    // The MCP response has content: [{type, text}]
    if (data.content && Array.isArray(data.content)) {
      const text = data.content.map(c => c.text || '').join('\\n');
      try {
        const parsed = JSON.parse(text);
        resultEl.innerHTML = syntaxHighlight(JSON.stringify(parsed, null, 2));
      } catch {
        resultEl.textContent = text;
      }
    } else {
      resultEl.innerHTML = syntaxHighlight(JSON.stringify(data, null, 2));
    }
    metaEl.textContent = 'Completed in ' + elapsed + 's | ' + tool.name;
  } catch (e) {
    resultEl.className = 'result-area';
    resultEl.innerHTML = '<span style="color:var(--red)">Request failed: ' + esc(e.message) + '</span>';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Call Tool';
  }
}

// ── Helpers ──────────────────────────────────────────────────────

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

function syntaxHighlight(json) {
  return json.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"(\\\\u[a-fA-F0-9]{4}|\\\\[^u]|[^\\\\"])*"(\\s*:)?/g, (match) => {
      let cls = 'json-str';
      if (match.endsWith(':')) { cls = 'json-key'; }
      return '<span class="' + cls + '">' + match + '</span>';
    })
    .replace(/\\b(-?\\d+(\\.\\d+)?([eE][+-]?\\d+)?)\\b/g, '<span class="json-num">$1</span>')
    .replace(/\\b(true|false)\\b/g, '<span class="json-bool">$1</span>')
    .replace(/\\bnull\\b/g, '<span class="json-null">null</span>');
}

// ── Init ─────────────────────────────────────────────────────────

document.getElementById('search').addEventListener('input', (e) => {
  renderToolList(e.target.value);
});

// Keyboard shortcut: Ctrl/Cmd+K focuses search
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
    e.preventDefault();
    document.getElementById('search').focus();
  }
});

// ── Config bar ───────────────────────────────────────────────────

async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    const cfg = await res.json();
    document.getElementById('cfg-host').value = cfg.host || '';
    document.getElementById('cfg-token').value = cfg.token || '';
  } catch { /* ignore */ }
}

document.getElementById('btn-connect').addEventListener('click', async () => {
  const host = document.getElementById('cfg-host').value.trim();
  const token = document.getElementById('cfg-token').value.trim();
  const btn = document.getElementById('btn-connect');
  const connStatus = document.getElementById('conn-status');

  if (!host || !token) {
    connStatus.textContent = 'Host and token are required';
    connStatus.className = 'conn-status err';
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span>Connecting…';
  connStatus.textContent = '';
  connStatus.className = 'conn-status';

  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ host, token }),
    });
    const data = await res.json();
    if (data.ok) {
      connStatus.textContent = 'Connected to ' + host;
      connStatus.className = 'conn-status ok';
      await loadTools();
    } else {
      connStatus.textContent = 'Failed: ' + (data.error || 'unknown error');
      connStatus.className = 'conn-status err';
    }
  } catch (e) {
    connStatus.textContent = 'Connection error: ' + e.message;
    connStatus.className = 'conn-status err';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Connect';
  }
});

// ── Tab switching ────────────────────────────────────────────────
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
  });
});

loadConfig();
loadTools();
</script>
</body>
</html>`;

// ── HTTP Server ──────────────────────────────────────────────────────

const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  try {
    // Serve HTML
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Length": Buffer.byteLength(HTML),
      });
      res.end(HTML);
      return;
    }

    // Get current config
    if (req.method === "GET" && url.pathname === "/api/config") {
      jsonResponse(res, 200, {
        host: currentPuppetHost,
        token: currentPuppetToken,
      });
      return;
    }

    // Update config and reconnect
    if (req.method === "POST" && url.pathname === "/api/config") {
      const body = JSON.parse(await readBody(req));
      const { host, token } = body as { host: string; token: string };
      if (!host || !token) {
        jsonResponse(res, 400, { ok: false, error: "host and token are required" });
        return;
      }
      currentPuppetHost = host;
      currentPuppetToken = token;
      try {
        await initMcpClient();
        // Verify the connection by calling get_pe_status on the actual PE server
        const statusResult = await mcpClient.callTool({ name: "get_pe_status", arguments: {} });
        const statusText = (statusResult.content as Array<{ type: string; text: string }>)
          .map((c) => c.text || "")
          .join("");
        if (statusText.startsWith("Error:")) {
          jsonResponse(res, 502, { ok: false, error: statusText.replace(/^Error:\s*/, "") });
          return;
        }
        jsonResponse(res, 200, { ok: true });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        jsonResponse(res, 500, { ok: false, error: msg });
      }
      return;
    }

    // List tools
    if (req.method === "GET" && url.pathname === "/api/tools") {
      const result = await mcpClient.listTools();
      jsonResponse(res, 200, result.tools);
      return;
    }

    // Call a tool
    if (req.method === "POST" && url.pathname === "/api/call") {
      const body = JSON.parse(await readBody(req));
      const { name, arguments: args } = body as {
        name: string;
        arguments: Record<string, unknown>;
      };
      const result = await mcpClient.callTool({ name, arguments: args });
      jsonResponse(res, 200, result);
      return;
    }

    // 404
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("HTTP error:", msg);
    jsonResponse(res, 500, { error: msg });
  }
});

// ── Main ─────────────────────────────────────────────────────────────

async function main() {
  await initMcpClient();
  const port = parseInt(process.env.PORT || "3000", 10);
  httpServer.listen(port, () => {
    console.error(`\nPuppet MCP Test Console: http://localhost:${port}\n`);
  });
}

// Cleanup on exit
function cleanup() {
  mcpClient?.close().catch(() => {});
  httpServer.close();
}
process.on("SIGINT", () => { cleanup(); process.exit(0); });
process.on("SIGTERM", () => { cleanup(); process.exit(0); });

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
