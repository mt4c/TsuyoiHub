/**
 * Renders the self-contained TsuyoiHub local Management Web UI.
 * Zero external CDN dependencies — works 100% offline on 127.0.0.1.
 */
export function renderManagementUiHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>TsuyoiHub — Local AI Agent Hub</title>
  <style>
    :root {
      --bg: #0d1117;
      --surface: #161b22;
      --surface-2: #1f2630;
      --border: #30363d;
      --text: #e6edf3;
      --muted: #8b949e;
      --accent: #58a6ff;
      --accent-hover: #79c0ff;
      --success: #3fb950;
      --warn: #d29922;
      --danger: #f85149;
      --radius: 8px;
      --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--font);
      background: var(--bg);
      color: var(--text);
      display: grid;
      grid-template-columns: 230px 1fr;
      min-height: 100vh;
    }
    aside {
      background: var(--surface);
      border-right: 1px solid var(--border);
      padding: 18px 14px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .brand {
      font-size: 18px;
      font-weight: 700;
      padding: 6px 10px 14px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .badge {
      font-size: 11px;
      font-family: var(--mono);
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--accent);
    }
    .badge.ok { color: var(--success); border-color: rgba(63,185,80,.4); }
    .badge.warn { color: var(--warn); border-color: rgba(210,153,34,.4); }
    nav button {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 1px solid transparent;
      color: var(--muted);
      padding: 9px 12px;
      border-radius: var(--radius);
      cursor: pointer;
      font-size: 14px;
      font-weight: 500;
      transition: background .12s, color .12s;
    }
    nav button:hover { background: var(--surface-2); color: var(--text); }
    nav button.active {
      background: rgba(88,166,255,.12);
      color: var(--accent);
      border-color: rgba(88,166,255,.35);
    }
    .sidebar-footer {
      margin-top: auto;
      padding-top: 12px;
      border-top: 1px solid var(--border);
      font-size: 12px;
      color: var(--muted);
      font-family: var(--mono);
      word-break: break-all;
    }
    main {
      padding: 24px 28px;
      max-width: 1180px;
      width: 100%;
    }
    h1 { margin: 0 0 6px; font-size: 22px; }
    h2 { margin: 18px 0 10px; font-size: 16px; color: var(--text); }
    p.sub { margin: 0 0 18px; color: var(--muted); font-size: 13px; }
    .panel { display: none; }
    .panel.active { display: block; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 16px;
    }
    .card .label { font-size: 12px; color: var(--muted); }
    .card .value { font-size: 24px; font-weight: 700; margin-top: 4px; font-family: var(--mono); }
    .split {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 900px) {
      body { grid-template-columns: 1fr; }
      aside { border-right: 0; border-bottom: 1px solid var(--border); }
      .split { grid-template-columns: 1fr; }
    }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    input, select, textarea {
      width: 100%;
      background: var(--bg);
      border: 1px solid var(--border);
      color: var(--text);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 13px;
      font-family: var(--font);
    }
    textarea { font-family: var(--mono); min-height: 110px; resize: vertical; }
    label.field { display: block; margin-bottom: 10px; font-size: 12px; color: var(--muted); }
    label.field span { display: block; margin-bottom: 4px; color: var(--text); font-weight: 500; }
    button.btn {
      background: var(--accent);
      color: #0d1117;
      border: 0;
      border-radius: 6px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    button.btn:hover { background: var(--accent-hover); }
    button.btn.secondary {
      background: var(--surface-2);
      color: var(--text);
      border: 1px solid var(--border);
    }
    button.btn.danger {
      background: rgba(248,81,73,.15);
      color: var(--danger);
      border: 1px solid rgba(248,81,73,.4);
    }
    button.btn.sm { padding: 4px 9px; font-size: 12px; }
    .list { display: flex; flex-direction: column; gap: 10px; }
    .item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 12px 14px;
    }
    .item-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .item-title { font-weight: 600; font-size: 14px; }
    .meta { font-size: 12px; color: var(--muted); font-family: var(--mono); }
    .tags { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
    .tag {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
      font-family: var(--mono);
    }
    pre.code {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 10px;
      overflow-x: auto;
      font-family: var(--mono);
      font-size: 12px;
      white-space: pre-wrap;
      margin: 8px 0 0;
    }
    #toast {
      position: fixed;
      right: 20px;
      bottom: 20px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--text);
      padding: 10px 14px;
      border-radius: var(--radius);
      font-size: 13px;
      display: none;
      max-width: 420px;
      box-shadow: 0 8px 24px rgba(0,0,0,.45);
      z-index: 100;
    }
    #toast.error { border-color: var(--danger); color: #ffdcd7; }
    #toast.ok { border-color: var(--success); }
    .hint { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .badge.err { color: var(--danger); border-color: rgba(248,81,73,.4); }
    .chart-box { width: 100%; overflow-x: auto; margin-top: 8px; }
    .chart-box svg { width: 100%; height: 170px; display: block; }
    table.data-table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 8px; }
    table.data-table th, table.data-table td {
      text-align: left;
      padding: 7px 8px;
      border-bottom: 1px solid var(--border);
      font-family: var(--mono);
    }
    table.data-table th { color: var(--muted); font-weight: 600; font-family: var(--font); }
    .log-row {
      display: grid;
      grid-template-columns: 155px 62px 86px 1fr 70px;
      gap: 8px;
      align-items: center;
      padding: 6px 10px;
      border-bottom: 1px solid var(--border);
      font-size: 12px;
      font-family: var(--mono);
    }
    .log-row:last-child { border-bottom: 0; }
    .lvl { text-transform: uppercase; font-weight: 700; font-size: 11px; text-align: center; padding: 2px 6px; border-radius: 4px; }
    .lvl.info { color: var(--accent); background: rgba(88,166,255,.12); }
    .lvl.warn { color: var(--warn); background: rgba(210,153,34,.15); }
    .lvl.error { color: var(--danger); background: rgba(248,81,73,.16); }
    .lvl.debug { color: var(--muted); background: var(--surface-2); }
    .seg-btn {
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .seg-btn.active { background: rgba(88,166,255,.15); color: var(--accent); border-color: rgba(88,166,255,.45); }
    .storage-bar {
      display: flex;
      height: 12px;
      border-radius: 999px;
      overflow: hidden;
      background: var(--bg);
      border: 1px solid var(--border);
      margin: 10px 0 12px;
    }
    .storage-seg { height: 100%; min-width: 2px; transition: width .2s; }
    .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; vertical-align: middle; }
    .progress-track {
      height: 10px;
      border-radius: 999px;
      background: var(--bg);
      border: 1px solid var(--border);
      overflow: hidden;
      margin: 8px 0;
    }
    .progress-fill { height: 100%; background: var(--success); border-radius: 999px; transition: width .2s; }
    .progress-fill.warn { background: var(--warn); }
    .progress-fill.danger { background: var(--danger); }
    .insight-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 6px;
      background: var(--bg);
      border: 1px solid var(--border);
      cursor: pointer;
      transition: border-color .15s;
    }
    .insight-item:hover { border-color: var(--accent); }
    .tag.clickable { cursor: pointer; }
    .tag.clickable:hover { border-color: var(--accent); color: var(--accent); }
    .health-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: 8px;
      margin-top: 8px;
    }
    .health-cell {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 10px;
    }
    .health-cell .h-lbl { font-size: 11px; color: var(--muted); }
    .health-cell .h-val { font-size: 14px; font-weight: 600; font-family: var(--mono); margin-top: 2px; }
    .copy-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 6px 10px;
      margin-top: 6px;
      font-family: var(--mono);
      font-size: 12px;
    }
    .copy-row code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <span>TsuyoiHub</span>
      <span id="port-badge" class="badge">:---</span>
    </div>
    <nav>
      <button data-tab="overview" class="active">Dashboard</button>
      <button data-tab="memory">Common Memory</button>
      <button data-tab="kb">Knowledge Base</button>
      <button data-tab="secret-kb">Secret KB</button>
      <button data-tab="bus">Service Bus</button>
      <button data-tab="logs">Logs</button>
      <button data-tab="settings">App Settings</button>
    </nav>
    <div class="sidebar-footer">
      <div>SSE: <span id="sse-status">connecting...</span></div>
      <div id="home-dir" style="margin-top:4px;"></div>
    </div>
  </aside>

  <main>
    <!-- OVERVIEW / DASHBOARD -->
    <section id="tab-overview" class="panel active">
      <div class="item-head" style="margin-bottom:6px;">
        <div>
          <h1>Dashboard</h1>
          <p class="sub" style="margin-bottom:0;">Usage, latency metrics, live hub status, and 30-day auto-rotated observability.</p>
        </div>
        <div class="row">
          <button class="seg-btn" data-window="1h">1h</button>
          <button class="seg-btn active" data-window="24h">24h</button>
          <button class="seg-btn" data-window="7d">7d</button>
          <button class="seg-btn" data-window="30d">30d</button>
          <button class="btn secondary sm" id="btn-refresh-metrics">Refresh</button>
        </div>
      </div>

      <div class="grid" style="margin-top:14px;">
        <div class="card"><div class="label">Requests (<span id="metric-window-label">24h</span>)</div><div class="value" id="metric-total">0</div></div>
        <div class="card"><div class="label">Error Rate</div><div class="value" id="metric-err-rate">0%</div></div>
        <div class="card"><div class="label">Avg Latency</div><div class="value" id="metric-avg-ms">0 ms</div></div>
        <div class="card"><div class="label">P95 Latency</div><div class="value" id="metric-p95-ms">0 ms</div></div>
      </div>

      <div class="split" style="margin-bottom:16px;">
        <div class="card">
          <div class="item-head">
            <span class="item-title">Usage (Requests &amp; Errors)</span>
            <span class="meta" id="metric-retention-meta">30-day retention</span>
          </div>
          <div id="chart-usage" class="chart-box"></div>
        </div>
        <div class="card">
          <div class="item-head">
            <span class="item-title">Latency (Avg &amp; P95 ms)</span>
            <span class="meta" id="metric-p99-meta">p50: 0ms · p99: 0ms</span>
          </div>
          <div id="chart-latency" class="chart-box"></div>
        </div>
      </div>

      <div class="grid">
        <div class="card"><div class="label">Memory Entries</div><div class="value" id="stat-memory">0</div></div>
        <div class="card"><div class="label">KB Entries</div><div class="value" id="stat-kb">0</div></div>
        <div class="card"><div class="label">Secret KB</div><div class="value" id="stat-secret-kb" style="font-size:18px;">Locked</div></div>
        <div class="card"><div class="label">Registered Agents</div><div class="value" id="stat-agents">0</div></div>
        <div class="card"><div class="label">Open Tasks</div><div class="value" id="stat-tasks">0</div></div>
      </div>

      <div class="split" style="margin-bottom:16px;">
        <div class="card">
          <div class="item-head">
            <span class="item-title">Disk Usage Breakdown</span>
            <span class="meta" id="disk-total-meta">Calculating...</span>
          </div>
          <div id="disk-bar" class="storage-bar"></div>
          <div id="disk-table"></div>
        </div>
        <div class="card">
          <div class="item-head">
            <span class="item-title">Most Used Knowledge</span>
            <span class="meta" id="popular-kb-meta">by search/tool hits</span>
          </div>
          <div id="popular-kb-list" class="list" style="margin-top:8px;"></div>
          <div style="margin-top:14px;">
            <div class="meta" style="margin-bottom:6px;text-transform:uppercase;letter-spacing:.04em;">Recently Updated</div>
            <div id="recent-kb-list" class="list"></div>
          </div>
        </div>
      </div>

      <div class="split" style="margin-bottom:16px;">
        <div class="card">
          <div class="item-head">
            <span class="item-title">Memory Budget &amp; KB Analytics</span>
            <span class="meta" id="mem-budget-meta">0 / 12000 chars</span>
          </div>
          <div class="progress-track"><div id="mem-budget-fill" class="progress-fill" style="width:0%;"></div></div>
          <div class="meta" id="mem-budget-sub">global.md bootstrap budget utilization</div>
          <div style="margin-top:14px;">
            <div class="meta" style="margin-bottom:6px;">Top Tags (click to filter KB)</div>
            <div id="insight-tags" class="tags"></div>
          </div>
          <div style="margin-top:12px;">
            <div class="meta" style="margin-bottom:6px;">Scopes</div>
            <div id="insight-scopes" class="tags"></div>
          </div>
        </div>
        <div class="card">
          <div class="item-head">
            <span class="item-title">Daemon Health &amp; Quick Connect</span>
            <span class="meta" id="health-platform-meta">-</span>
          </div>
          <div id="health-grid" class="health-grid"></div>
          <div style="margin-top:12px;">
            <div class="meta" style="margin-bottom:4px;">Quick Connect</div>
            <div class="copy-row">
              <code id="qc-mcp-url">http://127.0.0.1:47891/mcp</code>
              <button class="btn secondary sm" data-copy-el="qc-mcp-url">Copy</button>
            </div>
            <div class="copy-row">
              <code id="qc-link-cmd">tsuyoi link-agent copilot</code>
              <button class="btn secondary sm" data-copy-el="qc-link-cmd">Copy</button>
            </div>
            <div class="copy-row">
              <code id="qc-export-cmd">tsuyoi export ./tsuyoihub-backup --git</code>
              <button class="btn secondary sm" data-copy-el="qc-export-cmd">Copy</button>
            </div>
          </div>
        </div>
      </div>

      <div class="split" style="margin-bottom:16px;">
        <div class="card">
          <div class="item-head">
            <span class="item-title">Top Operations &amp; Endpoints</span>
            <span class="meta">count / avg / p95</span>
          </div>
          <div id="top-ops-table"></div>
        </div>
        <div class="card">
          <div class="item-head">
            <span class="item-title">Live Bus Activity (SSE)</span>
            <button class="btn secondary sm" id="btn-clear-events">Clear</button>
          </div>
          <div id="event-log" class="list" style="margin-top:8px;">
            <div class="meta">Waiting for live events...</div>
          </div>
        </div>
      </div>
    </section>

    <!-- MEMORY -->
    <section id="tab-memory" class="panel">
      <h1>Common Init Memory</h1>
      <p class="sub">Curated Markdown rules loaded by agents at session startup (<code>global.md</code>, <code>patterns/*</code>, <code>repos/*</code>).</p>
      <div class="split">
        <div>
          <div class="item-head">
            <h2 style="margin:0;">Entries</h2>
            <button class="btn secondary sm" id="btn-new-memory">+ New Entry</button>
          </div>
          <div id="memory-list" class="list" style="margin-top:10px;"></div>
        </div>
        <div class="card">
          <h2 style="margin-top:0;">Edit / Create Memory</h2>
          <form id="memory-form">
            <label class="field"><span>ID (e.g. global, patterns/code-review, repos/my-app)</span><input name="id" required /></label>
            <label class="field"><span>Title</span><input name="title" required /></label>
            <div class="row" style="margin-bottom:10px;">
              <label class="field" style="flex:1;margin:0;">
                <span>Scope</span>
                <select name="scope">
                  <option value="global">global</option>
                  <option value="role">role (patterns/*)</option>
                  <option value="project">project (repos/*)</option>
                </select>
              </label>
              <label class="field" style="width:110px;margin:0;">
                <span>Priority</span>
                <input name="priority" type="number" value="80" />
              </label>
            </div>
            <label class="field"><span>Tags (comma-separated)</span><input name="tags" placeholder="conventions, typescript" /></label>
            <label class="field"><span>Markdown Content</span><textarea name="content" required></textarea></label>
            <div class="row">
              <button class="btn" type="submit">Save Memory</button>
              <button class="btn secondary" type="button" id="btn-reset-memory">Clear</button>
            </div>
          </form>
        </div>
      </div>
    </section>

    <!-- KNOWLEDGE BASE -->
    <section id="tab-kb" class="panel">
      <h1>Knowledge Base</h1>
      <p class="sub">Shared Markdown + YAML frontmatter entries indexed with SQLite FTS5 BM25.</p>
      <div class="row" style="margin-bottom:14px;">
        <input id="kb-query" placeholder="Search KB (FTS5)..." style="max-width:340px;" />
        <input id="kb-scope" placeholder="Scope filter (e.g. global)" style="max-width:200px;" />
        <button class="btn" id="btn-kb-search">Search</button>
        <button class="btn secondary" id="btn-kb-reindex">Reindex FTS5</button>
      </div>
      <div class="split">
        <div id="kb-list" class="list"></div>
        <div class="card">
          <h2 style="margin-top:0;">Upsert KB Entry</h2>
          <form id="kb-form">
            <label class="field"><span>ID (optional slug)</span><input name="id" placeholder="auto-generated from title if empty" /></label>
            <label class="field"><span>Title</span><input name="title" required /></label>
            <label class="field"><span>Summary</span><input name="summary" /></label>
            <div class="row" style="margin-bottom:10px;">
              <label class="field" style="flex:1;margin:0;"><span>Scope</span><input name="scope" value="global" /></label>
              <label class="field" style="flex:1;margin:0;"><span>Tags (comma-separated)</span><input name="tags" placeholder="windows, nodejs" /></label>
            </div>
            <label class="field"><span>Content</span><textarea name="content" required></textarea></label>
            <div class="row">
              <button class="btn" type="submit">Save KB Entry</button>
              <button class="btn secondary" type="button" id="btn-reset-kb">Clear</button>
            </div>
          </form>
        </div>
      </div>
    </section>

    <!-- SECRET KNOWLEDGE BASE -->
    <section id="tab-secret-kb" class="panel">
      <div class="item-head" style="margin-bottom:6px;">
        <div>
          <h1>Secret Knowledge Base</h1>
          <p class="sub" style="margin-bottom:0;">AES-256-GCM encrypted at rest (Git-portable). Decrypted only in memory while unlocked — never stored in <code>state.db</code>.</p>
        </div>
        <div class="row">
          <span id="secret-status-badge" class="badge warn">Checking...</span>
          <button class="btn danger sm" id="btn-secret-lock" style="display:none;">Lock Now</button>
        </div>
      </div>

      <div id="secret-init-card" class="card" style="max-width:520px;margin-top:14px;display:none;">
        <h2 style="margin-top:0;">Initialize Secret KB Vault</h2>
        <p class="sub">Choose a master password (min 6 chars). Your password is never saved to disk.</p>
        <form id="secret-init-form">
          <label class="field"><span>Master Password</span><input name="password" type="password" minlength="6" required /></label>
          <label class="field"><span>Confirm Password</span><input name="confirm" type="password" minlength="6" required /></label>
          <label class="field"><span>Idle Auto-Lock (minutes, 0 = disabled)</span><input name="autoLockMinutes" type="number" min="0" max="1440" value="15" /></label>
          <button class="btn" type="submit">Initialize &amp; Unlock</button>
        </form>
      </div>

      <div id="secret-unlock-card" class="card" style="max-width:520px;margin-top:14px;display:none;">
        <h2 style="margin-top:0;">Unlock Secret KB</h2>
        <p class="sub" id="secret-locked-meta">Enter your password to decrypt entries into memory.</p>
        <form id="secret-unlock-form">
          <label class="field"><span>Master Password</span><input name="password" type="password" required /></label>
          <label class="field"><span>Idle Auto-Lock (minutes, 0 = disabled)</span><input name="autoLockMinutes" type="number" min="0" max="1440" value="15" /></label>
          <button class="btn" type="submit">Unlock Vault</button>
        </form>
      </div>

      <div id="secret-unlocked-area" style="display:none;margin-top:14px;">
        <div class="row" style="margin-bottom:14px;">
          <input id="secret-query" placeholder="Search Secret KB (in-memory FTS5)..." style="max-width:340px;" />
          <input id="secret-scope" placeholder="Scope filter" style="max-width:180px;" />
          <button class="btn" id="btn-secret-search">Search</button>
          <button class="btn secondary" id="btn-toggle-chpw">Change Password</button>
          <span class="meta" id="secret-expiry-meta"></span>
        </div>

        <div id="secret-chpw-card" class="card" style="max-width:520px;margin-bottom:14px;display:none;">
          <h2 style="margin-top:0;">Change Master Password</h2>
          <form id="secret-chpw-form">
            <label class="field"><span>Current Password</span><input name="currentPassword" type="password" required /></label>
            <label class="field"><span>New Password (min 6 chars)</span><input name="newPassword" type="password" minlength="6" required /></label>
            <button class="btn" type="submit">Re-encrypt Vault</button>
          </form>
        </div>

        <div class="split">
          <div id="secret-list" class="list"></div>
          <div class="card">
            <h2 style="margin-top:0;">Upsert Secret Entry</h2>
            <form id="secret-form">
              <label class="field"><span>ID (optional slug)</span><input name="id" placeholder="auto-generated from title if empty" /></label>
              <label class="field"><span>Title</span><input name="title" required /></label>
              <label class="field"><span>Summary</span><input name="summary" /></label>
              <div class="row" style="margin-bottom:10px;">
                <label class="field" style="flex:1;margin:0;"><span>Scope</span><input name="scope" value="global" /></label>
                <label class="field" style="flex:1;margin:0;"><span>Tags (comma-separated)</span><input name="tags" placeholder="credentials, prod" /></label>
              </div>
              <label class="field"><span>Sensitive Content</span><textarea name="content" required></textarea></label>
              <div class="row">
                <button class="btn" type="submit">Encrypt &amp; Save</button>
                <button class="btn secondary" type="button" id="btn-reset-secret">Clear</button>
              </div>
            </form>
          </div>
        </div>
      </div>
    </section>

    <!-- SERVICE BUS -->
    <section id="tab-bus" class="panel">
      <h1>Agent Service Bus</h1>
      <p class="sub">Inspect registered agents, manage shared handoff tasks, and publish messages.</p>
      <div class="split">
        <div>
          <h2 style="margin-top:0;">Registered Agents</h2>
          <div id="agents-list" class="list"></div>
          <h2>Shared Task Queue</h2>
          <div id="tasks-list" class="list"></div>
        </div>
        <div class="list">
          <div class="card">
            <h2 style="margin-top:0;">Create Task</h2>
            <form id="task-form">
              <label class="field"><span>Title</span><input name="title" required /></label>
              <label class="field"><span>Created By (Agent ID)</span><input name="createdBy" value="ui-admin" required /></label>
              <label class="field"><span>Description</span><textarea name="description" style="min-height:70px;"></textarea></label>
              <label class="field"><span>KB Refs (comma-separated IDs)</span><input name="kbRefs" /></label>
              <button class="btn" type="submit">Create Task</button>
            </form>
          </div>
          <div class="card">
            <h2 style="margin-top:0;">Send Bus Message</h2>
            <form id="msg-form">
              <div class="row" style="margin-bottom:10px;">
                <label class="field" style="flex:1;margin:0;"><span>Topic</span><input name="topic" value="handoff" required /></label>
                <label class="field" style="flex:1;margin:0;"><span>From Agent</span><input name="senderId" value="ui-admin" required /></label>
              </div>
              <label class="field"><span>To Agent (optional; blank = broadcast topic)</span><input name="recipientId" /></label>
              <label class="field"><span>Payload (JSON or text)</span><textarea name="payload" style="min-height:70px;" required></textarea></label>
              <button class="btn" type="submit">Publish Message</button>
            </form>
          </div>
        </div>
      </div>
    </section>

    <!-- LOGS -->
    <section id="tab-logs" class="panel">
      <div class="item-head" style="margin-bottom:6px;">
        <div>
          <h1>Logs</h1>
          <p class="sub" style="margin-bottom:0;">Structured application, HTTP, MCP, and Secret KB logs with daily/size auto-rotation and 30-day automatic deletion.</p>
        </div>
        <div class="row">
          <span id="logs-retention-badge" class="badge">30-day retention</span>
          <button class="btn secondary sm" id="btn-prune-obs">Run Retention Cleanup</button>
        </div>
      </div>

      <div class="row" style="margin:14px 0;">
        <select id="log-level" style="max-width:130px;">
          <option value="">All levels</option>
          <option value="info">info</option>
          <option value="warn">warn</option>
          <option value="error">error</option>
          <option value="debug">debug</option>
        </select>
        <input id="log-source" placeholder="Source (http, mcp, daemon, secret-kb)" style="max-width:240px;" />
        <input id="log-search" placeholder="Search log messages..." style="max-width:260px;" />
        <button class="btn" id="btn-logs-refresh">Refresh</button>
      </div>

      <div class="card" style="padding:0;overflow:hidden;">
        <div id="logs-list">
          <div class="meta" style="padding:14px;">Loading logs...</div>
        </div>
      </div>
    </section>

    <!-- SETTINGS -->
    <section id="tab-settings" class="panel">
      <h1>App Settings</h1>
      <p class="sub">Configure local server port and memory budget. Changing the port saves to <code>local.yaml</code> and rebinds the server live.</p>
      <div class="card" style="max-width:560px;">
        <form id="settings-form">
          <label class="field">
            <span>Local Server Port</span>
            <input name="port" type="number" min="1024" max="65535" required />
            <div class="hint">Default is <strong>47891</strong> (high unregistered port so it won't block local dev services like 3000, 5173, 8000, or 8080). Valid range: 1024–65535.</div>
          </label>
          <label class="field">
            <span>Bind Host</span>
            <input name="host" readonly />
            <div class="hint">Bound to loopback for local-only security.</div>
          </label>
          <label class="field">
            <span>Memory Bootstrap Max Characters</span>
            <input name="maxBootstrapChars" type="number" min="500" max="200000" required />
            <div class="hint">Saved in portable <code>config.yaml</code>.</div>
          </label>
          <div class="row" style="margin-top:14px;">
            <button class="btn" type="submit">Save &amp; Apply</button>
            <button class="btn secondary" type="button" id="btn-reload-settings">Reload</button>
          </div>
        </form>
      </div>
    </section>
  </main>

  <div id="toast"></div>

  <script>
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => Array.from(document.querySelectorAll(sel));

    function esc(str) {
      return String(str ?? "").replace(/[&<>"']/g, (c) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
      }[c]));
    }

    let toastTimer;
    function toast(msg, kind = "ok") {
      const el = $("#toast");
      el.textContent = msg;
      el.className = kind;
      el.style.display = "block";
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.style.display = "none"; }, 3800);
    }

    async function api(url, opts = {}) {
      const res = await fetch(url, {
        credentials: "same-origin",
        headers: { "content-type": "application/json", ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
      return data;
    }

    function switchTab(name) {
      $$("nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
      $$(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
      location.hash = name;
    }

    $$("nav button").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

    async function loadSettings() {
      const s = await api("/api/settings");
      $("#port-badge").textContent = ":" + s.daemon.activePort;
      $("#home-dir").textContent = s.paths.homeDir;
      const form = $("#settings-form");
      form.port.value = s.daemon.port;
      form.host.value = s.daemon.host;
      form.maxBootstrapChars.value = s.memory.maxBootstrapChars;
      return s;
    }

    async function loadMemory() {
      const { entries } = await api("/api/memory");
      $("#stat-memory").textContent = String(entries.length);
      const list = $("#memory-list");
      if (!entries.length) {
        list.innerHTML = '<div class="meta">No memory entries yet.</div>';
        return;
      }
      list.innerHTML = entries.map((e) => \`
        <div class="item">
          <div class="item-head">
            <span class="item-title">\${esc(e.title)}</span>
            <div class="row">
              <span class="badge">\${esc(e.scope)}</span>
              <button class="btn secondary sm" data-edit-mem="\${esc(e.id)}">Edit</button>
              <button class="btn danger sm" data-del-mem="\${esc(e.id)}">Delete</button>
            </div>
          </div>
          <div class="meta">id: \${esc(e.id)} · priority: \${e.priority}</div>
          <div class="tags">\${(e.tags || []).map((t) => '<span class="tag">' + esc(t) + '</span>').join("")}</div>
          <pre class="code">\${esc(e.content.slice(0, 320))}\${e.content.length > 320 ? "\\n..." : ""}</pre>
        </div>
      \`).join("");

      const byId = new Map(entries.map((e) => [e.id, e]));
      list.querySelectorAll("[data-edit-mem]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const entry = byId.get(btn.dataset.editMem);
          if (!entry) return;
          const f = $("#memory-form");
          f.id.value = entry.id;
          f.title.value = entry.title;
          f.scope.value = entry.scope;
          f.priority.value = entry.priority;
          f.tags.value = (entry.tags || []).join(", ");
          f.content.value = entry.content;
        });
      });
      list.querySelectorAll("[data-del-mem]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await api("/api/memory?id=" + encodeURIComponent(btn.dataset.delMem), { method: "DELETE" });
            toast("Deleted memory entry");
            await loadMemory();
          } catch (err) { toast(err.message, "error"); }
        });
      });
    }

    async function loadKb() {
      const q = $("#kb-query").value.trim();
      const scope = $("#kb-scope").value.trim();
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (scope) params.set("scope", scope);
      const { results } = await api("/api/kb/search?" + params.toString());
      if (!q && !scope) $("#stat-kb").textContent = String(results.length);
      const list = $("#kb-list");
      if (!results.length) {
        list.innerHTML = '<div class="meta">No matching KB entries.</div>';
        return;
      }
      list.innerHTML = results.map(({ entry }) => \`
        <div class="item">
          <div class="item-head">
            <span class="item-title">\${esc(entry.title)}</span>
            <div class="row">
              <span class="badge">\${esc(entry.scope)}</span>
              <button class="btn secondary sm" data-edit-kb="\${esc(entry.id)}">Edit</button>
              <button class="btn danger sm" data-del-kb="\${esc(entry.id)}">Delete</button>
            </div>
          </div>
          <div class="meta">id: \${esc(entry.id)}\${entry.summary ? " · " + esc(entry.summary) : ""}</div>
          <div class="tags">\${(entry.tags || []).map((t) => '<span class="tag">' + esc(t) + '</span>').join("")}</div>
          <pre class="code">\${esc(entry.content.slice(0, 320))}\${entry.content.length > 320 ? "\\n..." : ""}</pre>
        </div>
      \`).join("");

      const byId = new Map(results.map((r) => [r.entry.id, r.entry]));
      list.querySelectorAll("[data-edit-kb]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const entry = byId.get(btn.dataset.editKb);
          if (!entry) return;
          const f = $("#kb-form");
          f.id.value = entry.id;
          f.title.value = entry.title;
          f.summary.value = entry.summary || "";
          f.scope.value = entry.scope;
          f.tags.value = (entry.tags || []).join(", ");
          f.content.value = entry.content;
        });
      });
      list.querySelectorAll("[data-del-kb]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await api("/api/kb/" + encodeURIComponent(btn.dataset.delKb), { method: "DELETE" });
            toast("Deleted KB entry");
            await loadKb();
          } catch (err) { toast(err.message, "error"); }
        });
      });
    }

    async function loadBus() {
      const [{ agents }, { tasks }] = await Promise.all([
        api("/api/bus/agents"),
        api("/api/bus/tasks"),
      ]);
      $("#stat-agents").textContent = String(agents.length);
      $("#stat-tasks").textContent = String(tasks.filter((t) => t.status === "open").length);

      $("#agents-list").innerHTML = agents.length
        ? agents.map((a) => \`
            <div class="item">
              <div class="item-head">
                <span class="item-title">\${esc(a.name)}</span>
                <span class="badge ok">\${esc(a.agentId)}</span>
              </div>
              <div class="meta">role: \${esc(a.role || "-")} · repo: \${esc(a.repo || "-")}</div>
              <div class="tags">\${(a.capabilities || []).map((c) => '<span class="tag">' + esc(c) + '</span>').join("")}</div>
            </div>
          \`).join("")
        : '<div class="meta">No registered agents yet.</div>';

      const tasksEl = $("#tasks-list");
      tasksEl.innerHTML = tasks.length
        ? tasks.map((t) => \`
            <div class="item">
              <div class="item-head">
                <span class="item-title">\${esc(t.title)}</span>
                <span class="badge \${t.status === "completed" ? "ok" : t.status === "claimed" ? "warn" : ""}">\${esc(t.status)}</span>
              </div>
              <div class="meta">by: \${esc(t.createdBy)}\${t.claimedBy ? " · claimed: " + esc(t.claimedBy) : ""}</div>
              \${t.description ? '<div style="margin-top:6px;font-size:13px;">' + esc(t.description) + '</div>' : ""}
              \${t.resultSummary ? '<div class="meta" style="margin-top:6px;">result: ' + esc(t.resultSummary) + '</div>' : ""}
              <div class="row" style="margin-top:8px;">
                \${t.status === "open" ? '<button class="btn secondary sm" data-claim="' + esc(t.taskId) + '">Claim</button>' : ""}
                \${t.status !== "completed" ? '<button class="btn sm" data-complete="' + esc(t.taskId) + '">Complete</button>' : ""}
              </div>
            </div>
          \`).join("")
        : '<div class="meta">No tasks in queue.</div>';

      tasksEl.querySelectorAll("[data-claim]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await api("/api/bus/tasks/" + encodeURIComponent(btn.dataset.claim) + "/claim", {
              method: "POST",
              body: JSON.stringify({ agentId: "ui-admin" }),
            });
            toast("Task claimed");
            await loadBus();
          } catch (err) { toast(err.message, "error"); }
        });
      });
      tasksEl.querySelectorAll("[data-complete]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await api("/api/bus/tasks/" + encodeURIComponent(btn.dataset.complete) + "/complete", {
              method: "POST",
              body: JSON.stringify({ agentId: "ui-admin", resultSummary: "Completed via Web UI" }),
            });
            toast("Task completed");
            await loadBus();
          } catch (err) { toast(err.message, "error"); }
        });
      });
    }

    $("#memory-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api("/api/memory", {
          method: "POST",
          body: JSON.stringify({
            id: f.id.value.trim(),
            title: f.title.value.trim(),
            scope: f.scope.value,
            priority: Number(f.priority.value) || 80,
            tags: f.tags.value.split(",").map((s) => s.trim()).filter(Boolean),
            content: f.content.value,
          }),
        });
        toast("Memory saved");
        await loadMemory();
      } catch (err) { toast(err.message, "error"); }
    });
    $("#btn-new-memory").addEventListener("click", () => $("#memory-form").reset());
    $("#btn-reset-memory").addEventListener("click", () => $("#memory-form").reset());

    $("#kb-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const body = {
          title: f.title.value.trim(),
          summary: f.summary.value.trim(),
          scope: f.scope.value.trim() || "global",
          tags: f.tags.value.split(",").map((s) => s.trim()).filter(Boolean),
          content: f.content.value,
        };
        if (f.id.value.trim()) body.id = f.id.value.trim();
        await api("/api/kb/upsert", { method: "POST", body: JSON.stringify(body) });
        toast("KB entry saved");
        f.reset();
        f.scope.value = "global";
        await loadKb();
      } catch (err) { toast(err.message, "error"); }
    });
    $("#btn-reset-kb").addEventListener("click", () => { $("#kb-form").reset(); $("#kb-form").scope.value = "global"; });
    $("#btn-kb-search").addEventListener("click", () => loadKb());
    $("#kb-query").addEventListener("keydown", (e) => { if (e.key === "Enter") loadKb(); });
    $("#btn-kb-reindex").addEventListener("click", async () => {
      try {
        const { indexed } = await api("/api/kb/reindex", { method: "POST", body: "{}" });
        toast("Reindexed " + indexed + " KB entries");
        await loadKb();
      } catch (err) { toast(err.message, "error"); }
    });

    $("#task-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api("/api/bus/tasks", {
          method: "POST",
          body: JSON.stringify({
            title: f.title.value.trim(),
            createdBy: f.createdBy.value.trim(),
            description: f.description.value,
            kbRefs: f.kbRefs.value.split(",").map((s) => s.trim()).filter(Boolean),
          }),
        });
        toast("Task created");
        f.reset();
        f.createdBy.value = "ui-admin";
        await loadBus();
      } catch (err) { toast(err.message, "error"); }
    });

    $("#msg-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      let payload = f.payload.value;
      try { payload = JSON.parse(payload); } catch {}
      try {
        const body = {
          topic: f.topic.value.trim(),
          senderId: f.senderId.value.trim(),
          payload,
        };
        if (f.recipientId.value.trim()) body.recipientId = f.recipientId.value.trim();
        await api("/api/bus/send", { method: "POST", body: JSON.stringify(body) });
        toast("Message published");
        f.payload.value = "";
      } catch (err) { toast(err.message, "error"); }
    });

    $("#settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const res = await api("/api/settings", {
          method: "PUT",
          body: JSON.stringify({
            port: Number(f.port.value),
            maxBootstrapChars: Number(f.maxBootstrapChars.value),
            applyNow: true,
          }),
        });
        if (res.rebound && res.redirectUrl) {
          toast("Port updated to " + res.daemon.activePort + ". Redirecting...");
          setTimeout(() => { window.location.href = res.redirectUrl + "#settings"; }, 400);
        } else {
          toast("Settings saved");
          await loadSettings();
        }
      } catch (err) { toast(err.message, "error"); }
    });
    $("#btn-reload-settings").addEventListener("click", () => loadSettings());
    $("#btn-clear-events").addEventListener("click", () => {
      $("#event-log").innerHTML = '<div class="meta">Cleared.</div>';
    });

    function fmtBytes(bytes) {
      if (!bytes || bytes < 1024) return (bytes || 0) + " B";
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
      return (bytes / (1024 * 1024)).toFixed(2) + " MB";
    }

    let activeMetricWindow = "24h";

    function renderUsageChart(series) {
      const box = $("#chart-usage");
      if (!series || !series.length) {
        box.innerHTML = '<div class="meta">No usage data yet.</div>';
        return;
      }
      const w = 520, h = 160, padL = 34, padR = 10, padT = 12, padB = 24;
      const plotW = w - padL - padR, plotH = h - padT - padB;
      const maxVal = Math.max(1, ...series.map((b) => b.count));
      const bw = Math.max(4, plotW / series.length - 3);
      const bars = series.map((b, i) => {
        const x = padL + i * (plotW / series.length) + 1.5;
        const barH = (b.count / maxVal) * plotH;
        const errH = (b.errorCount / maxVal) * plotH;
        const y = padT + plotH - barH;
        const showLabel = series.length <= 12 || i % Math.ceil(series.length / 8) === 0;
        return \`
          <rect x="\${x.toFixed(1)}" y="\${y.toFixed(1)}" width="\${bw.toFixed(1)}" height="\${Math.max(1, barH).toFixed(1)}" rx="2" fill="#58a6ff" opacity="0.85">
            <title>\${esc(b.label)}: \${b.count} reqs (\${b.errorCount} errs)</title>
          </rect>
          \${b.errorCount > 0 ? '<rect x="' + x.toFixed(1) + '" y="' + (padT + plotH - errH).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, errH).toFixed(1) + '" rx="2" fill="#f85149"></rect>' : ""}
          \${showLabel ? '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" fill="#8b949e" font-size="10">' + esc(b.label) + '</text>' : ""}
        \`;
      }).join("");
      box.innerHTML = \`
        <svg viewBox="0 0 \${w} \${h}">
          <line x1="\${padL}" y1="\${padT + plotH}" x2="\${w - padR}" y2="\${padT + plotH}" stroke="#30363d" />
          <text x="\${padL - 4}" y="\${padT + 8}" text-anchor="end" fill="#8b949e" font-size="10">\${maxVal}</text>
          <text x="\${padL - 4}" y="\${padT + plotH}" text-anchor="end" fill="#8b949e" font-size="10">0</text>
          \${bars}
        </svg>
      \`;
    }

    function renderLatencyChart(series) {
      const box = $("#chart-latency");
      if (!series || !series.length) {
        box.innerHTML = '<div class="meta">No latency data yet.</div>';
        return;
      }
      const w = 520, h = 160, padL = 40, padR = 10, padT = 12, padB = 24;
      const plotW = w - padL - padR, plotH = h - padT - padB;
      const maxMs = Math.max(1, ...series.map((b) => Math.max(b.avgLatencyMs, b.p95LatencyMs)));
      const stepX = series.length > 1 ? plotW / (series.length - 1) : plotW;
      const avgPts = series.map((b, i) => (padL + i * stepX).toFixed(1) + "," + (padT + plotH - (b.avgLatencyMs / maxMs) * plotH).toFixed(1)).join(" ");
      const p95Pts = series.map((b, i) => (padL + i * stepX).toFixed(1) + "," + (padT + plotH - (b.p95LatencyMs / maxMs) * plotH).toFixed(1)).join(" ");
      const labels = series.map((b, i) => {
        const show = series.length <= 12 || i % Math.ceil(series.length / 8) === 0;
        return show ? '<text x="' + (padL + i * stepX).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle" fill="#8b949e" font-size="10">' + esc(b.label) + '</text>' : "";
      }).join("");
      box.innerHTML = \`
        <svg viewBox="0 0 \${w} \${h}">
          <line x1="\${padL}" y1="\${padT + plotH}" x2="\${w - padR}" y2="\${padT + plotH}" stroke="#30363d" />
          <text x="\${padL - 4}" y="\${padT + 8}" text-anchor="end" fill="#8b949e" font-size="10">\${Math.round(maxMs)}ms</text>
          <text x="\${padL - 4}" y="\${padT + plotH}" text-anchor="end" fill="#8b949e" font-size="10">0</text>
          <polyline fill="none" stroke="#d29922" stroke-width="1.8" stroke-dasharray="4 2" points="\${p95Pts}" />
          <polyline fill="none" stroke="#3fb950" stroke-width="2" points="\${avgPts}" />
          \${labels}
        </svg>
        <div class="meta" style="margin-top:4px;"><span style="color:#3fb950;">━ Avg</span> &nbsp; <span style="color:#d29922;">┅ P95</span></div>
      \`;
    }

    async function loadMetrics() {
      const m = await api("/api/metrics?window=" + encodeURIComponent(activeMetricWindow));
      $("#metric-window-label").textContent = m.window;
      $("#metric-total").textContent = String(m.totalRequests);
      $("#metric-err-rate").textContent = m.errorRate.toFixed(1) + "%";
      $("#metric-avg-ms").textContent = m.avgLatencyMs.toFixed(1) + " ms";
      $("#metric-p95-ms").textContent = m.p95LatencyMs.toFixed(1) + " ms";
      $("#metric-p99-meta").textContent = "p50: " + m.p50LatencyMs + "ms · p99: " + m.p99LatencyMs + "ms";
      $("#metric-retention-meta").textContent =
        m.retention.retentionDays + "d retention · " + m.retention.fileCount + " file(s) (" + fmtBytes(m.retention.totalBytes) + ")";
      renderUsageChart(m.timeSeries);
      renderLatencyChart(m.timeSeries);

      const opsEl = $("#top-ops-table");
      if (!m.topOperations || !m.topOperations.length) {
        opsEl.innerHTML = '<div class="meta" style="margin-top:8px;">No operations recorded in this window yet.</div>';
      } else {
        opsEl.innerHTML = \`
          <table class="data-table">
            <thead><tr><th>Operation</th><th>Count</th><th>Err</th><th>Avg</th><th>P95</th></tr></thead>
            <tbody>
              \${m.topOperations.map((o) => \`
                <tr>
                  <td><span class="tag">\${esc(o.kind)}</span> \${esc(o.name)}</td>
                  <td>\${o.count}</td>
                  <td style="color:\${o.errorCount > 0 ? "var(--danger)" : "var(--muted)"};">\${o.errorCount}</td>
                  <td>\${o.avgLatencyMs}ms</td>
                  <td>\${o.p95LatencyMs}ms</td>
                </tr>
              \`).join("")}
            </tbody>
          </table>
        \`;
      }
    }

    function fmtUptime(sec) {
      sec = Math.max(0, Math.floor(sec || 0));
      const d = Math.floor(sec / 86400);
      const h = Math.floor((sec % 86400) / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const s = sec % 60;
      if (d > 0) return d + "d " + h + "h";
      if (h > 0) return h + "h " + m + "m";
      if (m > 0) return m + "m " + s + "s";
      return s + "s";
    }

    const DISK_COLORS = {
      "kb": "#58a6ff",
      "memory": "#3fb950",
      "secret-kb": "#a371f7",
      "state-db": "#d29922",
      "logs": "#f0883e",
      "metrics": "#39c5cf",
      "config": "#8b949e",
    };

    async function loadInsights() {
      const ins = await api("/api/insights?window=" + encodeURIComponent(activeMetricWindow));

      // 1. Disk Usage Breakdown
      $("#disk-total-meta").textContent = fmtBytes(ins.disk.totalBytes) + " · " + ins.disk.totalFiles + " files";
      const nonZero = ins.disk.areas.filter((a) => a.bytes > 0);
      $("#disk-bar").innerHTML = nonZero.length
        ? nonZero.map((a) => \`<div class="storage-seg" style="width:\${Math.max(1.5, a.percentage)}%;background:\${DISK_COLORS[a.id] || "#8b949e"};" title="\${esc(a.label)}: \${fmtBytes(a.bytes)} (\${a.percentage}%)"></div>\`).join("")
        : '<div class="storage-seg" style="width:100%;background:var(--surface-2);"></div>';

      $("#disk-table").innerHTML = \`
        <table class="data-table">
          <thead><tr><th>Area</th><th>Sync</th><th>Files</th><th>Size</th><th>%</th></tr></thead>
          <tbody>
            \${ins.disk.areas.map((a) => \`
              <tr>
                <td><span class="dot" style="background:\${DISK_COLORS[a.id] || "#8b949e"};"></span>\${esc(a.label)}</td>
                <td><span class="tag">\${a.portable ? "portable" : "local"}</span></td>
                <td>\${a.files}</td>
                <td>\${fmtBytes(a.bytes)}</td>
                <td>\${a.percentage}%</td>
              </tr>
            \`).join("")}
          </tbody>
        </table>
      \`;

      // 2. Most Used Knowledge & Recently Updated
      $("#popular-kb-meta").textContent = "window: " + ins.window;
      const popEl = $("#popular-kb-list");
      if (!ins.mostUsedKnowledge.length) {
        popEl.innerHTML = '<div class="meta">No KB hits recorded in this window yet. Search or query KB via MCP/UI to track usage.</div>';
      } else {
        popEl.innerHTML = ins.mostUsedKnowledge.map((k, idx) => \`
          <div class="insight-item" data-jump-kb="\${esc(k.title)}">
            <div style="min-width:0;">
              <div class="item-title" style="font-size:13px;">#\${idx + 1} \${esc(k.title)}</div>
              <div class="meta">\${esc(k.scope)}\${k.tags.length ? " · " + esc(k.tags.join(", ")) : ""}</div>
            </div>
            <span class="badge ok">\${k.hits} hit\${k.hits === 1 ? "" : "s"}</span>
          </div>
        \`).join("");
      }

      const recEl = $("#recent-kb-list");
      if (!ins.recentKnowledge.length) {
        recEl.innerHTML = '<div class="meta">No KB entries yet.</div>';
      } else {
        recEl.innerHTML = ins.recentKnowledge.slice(0, 4).map((k) => \`
          <div class="insight-item" data-jump-kb="\${esc(k.title)}">
            <div style="min-width:0;">
              <div class="item-title" style="font-size:13px;">\${esc(k.title)}</div>
              <div class="meta">\${esc(k.scope)}</div>
            </div>
            <span class="meta">\${esc(new Date(k.updatedAt).toLocaleDateString())}</span>
          </div>
        \`).join("");
      }

      $$("[data-jump-kb]").forEach((row) => {
        row.addEventListener("click", () => {
          $("#kb-query").value = row.dataset.jumpKb;
          $("#kb-scope").value = "";
          switchTab("kb");
          loadKb().catch(() => {});
        });
      });

      // 3. Memory Budget & KB Tags / Scopes
      const mb = ins.memoryBudget;
      $("#mem-budget-meta").textContent = mb.globalChars + " / " + mb.maxBootstrapChars + " chars (" + mb.utilizationPct + "%)";
      const fill = $("#mem-budget-fill");
      fill.style.width = Math.min(100, mb.utilizationPct) + "%";
      fill.className = "progress-fill" + (mb.utilizationPct >= 90 ? " danger" : mb.utilizationPct >= 70 ? " warn" : "");
      $("#mem-budget-sub").textContent =
        "Total memory: " + mb.totalMemoryChars + " chars · " + mb.patternCount + " pattern(s) · " + mb.repoCount + " repo override(s)";

      $("#insight-tags").innerHTML = ins.topTags.length
        ? ins.topTags.map((t) => \`<span class="tag clickable" data-filter-tag="\${esc(t.name)}">#\${esc(t.name)} (\${t.count})</span>\`).join("")
        : '<span class="meta">No tags yet.</span>';
      $$("[data-filter-tag]").forEach((el) => {
        el.addEventListener("click", () => {
          $("#kb-query").value = el.dataset.filterTag;
          $("#kb-scope").value = "";
          switchTab("kb");
          loadKb().catch(() => {});
        });
      });

      $("#insight-scopes").innerHTML = ins.scopes.length
        ? ins.scopes.map((s) => \`<span class="tag clickable" data-filter-scope="\${esc(s.name)}">\${esc(s.name)} (\${s.count})</span>\`).join("")
        : '<span class="meta">No scopes yet.</span>';
      $$("[data-filter-scope]").forEach((el) => {
        el.addEventListener("click", () => {
          $("#kb-query").value = "";
          $("#kb-scope").value = el.dataset.filterScope;
          switchTab("kb");
          loadKb().catch(() => {});
        });
      });

      // 4. Daemon Health & Quick Connect
      const h = ins.health;
      $("#health-platform-meta").textContent = h.platform + "/" + h.arch + " · " + h.nodeVersion;
      const t = ins.tasksByStatus || {};
      $("#health-grid").innerHTML = \`
        <div class="health-cell"><div class="h-lbl">Uptime</div><div class="h-val">\${fmtUptime(h.uptimeSeconds)}</div></div>
        <div class="health-cell"><div class="h-lbl">Memory RSS</div><div class="h-val">\${fmtBytes(h.rssBytes)}</div></div>
        <div class="health-cell"><div class="h-lbl">Heap Used</div><div class="h-val">\${fmtBytes(h.heapUsedBytes)}</div></div>
        <div class="health-cell"><div class="h-lbl">SSE Clients</div><div class="h-val">\${h.sseClients}</div></div>
        <div class="health-cell"><div class="h-lbl">Agents Online</div><div class="h-val">\${ins.agents.online}/\${ins.agents.total}</div></div>
        <div class="health-cell"><div class="h-lbl">Tasks Done</div><div class="h-val">\${t.completed || 0}/\${(t.open || 0) + (t.claimed || 0) + (t.completed || 0) + (t.failed || 0)}</div></div>
      \`;
      $("#qc-mcp-url").textContent = location.origin + "/mcp";
    }

    $$("[data-copy-el]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const el = document.getElementById(btn.dataset.copyEl);
        if (!el) return;
        try {
          await navigator.clipboard.writeText(el.textContent || "");
          toast("Copied to clipboard");
        } catch {
          toast("Copy failed — select text manually", "error");
        }
      });
    });

    $$("[data-window]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeMetricWindow = btn.dataset.window;
        $$("[data-window]").forEach((b) => b.classList.toggle("active", b === btn));
        Promise.all([loadMetrics(), loadInsights()]).catch((err) => toast(err.message, "error"));
      });
    });
    $("#btn-refresh-metrics").addEventListener("click", () => {
      Promise.all([loadMetrics(), loadInsights()]).catch((err) => toast(err.message, "error"));
    });

    async function loadLogs() {
      const params = new URLSearchParams();
      const level = $("#log-level").value;
      const source = $("#log-source").value.trim();
      const search = $("#log-search").value.trim();
      if (level) params.set("level", level);
      if (source) params.set("source", source);
      if (search) params.set("search", search);
      params.set("limit", "150");
      const { logs, retention } = await api("/api/logs?" + params.toString());
      $("#logs-retention-badge").textContent =
        retention.retentionDays + "d retention · " + retention.fileCount + " file(s) (" + fmtBytes(retention.totalBytes) + ")";
      const list = $("#logs-list");
      if (!logs || !logs.length) {
        list.innerHTML = '<div class="meta" style="padding:14px;">No matching log records.</div>';
        return;
      }
      list.innerHTML = logs.map((r) => \`
        <div class="log-row">
          <span class="meta">\${esc(new Date(r.ts).toLocaleString())}</span>
          <span class="lvl \${esc(r.level)}">\${esc(r.level)}</span>
          <span class="meta">\${esc(r.source)}</span>
          <span>\${esc(r.message)}</span>
          <span class="meta" style="text-align:right;">\${r.durationMs !== undefined ? r.durationMs + "ms" : ""}</span>
        </div>
      \`).join("");
    }

    $("#btn-logs-refresh").addEventListener("click", () => loadLogs().catch((err) => toast(err.message, "error")));
    $("#log-level").addEventListener("change", () => loadLogs().catch((err) => toast(err.message, "error")));
    $("#log-search").addEventListener("keydown", (e) => { if (e.key === "Enter") loadLogs().catch((err) => toast(err.message, "error")); });
    $("#btn-prune-obs").addEventListener("click", async () => {
      try {
        const r = await api("/api/observability/prune", { method: "POST", body: "{}" });
        toast("Cleanup done: removed " + r.prunedLogFiles + " log & " + r.prunedMetricFiles + " metric expired files");
        await Promise.all([loadLogs(), loadMetrics()]);
      } catch (err) { toast(err.message, "error"); }
    });

    async function loadSecretKbStatus() {
      const s = await api("/api/secret-kb/status");
      const badge = $("#secret-status-badge");
      const dashStat = $("#stat-secret-kb");
      const lockBtn = $("#btn-secret-lock");
      const initCard = $("#secret-init-card");
      const unlockCard = $("#secret-unlock-card");
      const unlockedArea = $("#secret-unlocked-area");

      if (!s.initialized) {
        badge.textContent = "Not initialized";
        badge.className = "badge";
        dashStat.textContent = "Unset";
        lockBtn.style.display = "none";
        initCard.style.display = "block";
        unlockCard.style.display = "none";
        unlockedArea.style.display = "none";
      } else if (!s.unlocked) {
        badge.textContent = "Locked (" + s.entryCount + ")";
        badge.className = "badge warn";
        dashStat.textContent = "Locked (" + s.entryCount + ")";
        lockBtn.style.display = "none";
        initCard.style.display = "none";
        unlockCard.style.display = "block";
        unlockedArea.style.display = "none";
        $("#secret-locked-meta").textContent = s.entryCount + " encrypted entry(s) stored in ~/.tsuyoihub/secret-kb/. Enter password to unlock.";
      } else {
        badge.textContent = "Unlocked (" + s.entryCount + ")";
        badge.className = "badge ok";
        dashStat.textContent = "Unlocked (" + s.entryCount + ")";
        lockBtn.style.display = "inline-block";
        initCard.style.display = "none";
        unlockCard.style.display = "none";
        unlockedArea.style.display = "block";
        $("#secret-expiry-meta").textContent = s.expiresAt
          ? "Auto-locks at " + new Date(s.expiresAt).toLocaleTimeString()
          : "Auto-lock disabled";
        await loadSecretKbEntries();
      }
      return s;
    }

    async function loadSecretKbEntries() {
      const q = $("#secret-query").value.trim();
      const scope = $("#secret-scope").value.trim();
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (scope) params.set("scope", scope);
      const { results } = await api("/api/secret-kb/search?" + params.toString());
      const list = $("#secret-list");
      if (!results.length) {
        list.innerHTML = '<div class="meta">No encrypted entries yet.</div>';
        return;
      }
      list.innerHTML = results.map(({ entry }) => \`
        <div class="item">
          <div class="item-head">
            <span class="item-title">\${esc(entry.title)}</span>
            <div class="row">
              <span class="badge ok">\${esc(entry.scope)}</span>
              <button class="btn secondary sm" data-edit-secret="\${esc(entry.id)}">Edit</button>
              <button class="btn danger sm" data-del-secret="\${esc(entry.id)}">Delete</button>
            </div>
          </div>
          <div class="meta">id: \${esc(entry.id)}\${entry.summary ? " · " + esc(entry.summary) : ""}</div>
          <div class="tags">\${(entry.tags || []).map((t) => '<span class="tag">' + esc(t) + '</span>').join("")}</div>
          <pre class="code">\${esc(entry.content.slice(0, 320))}\${entry.content.length > 320 ? "\\n..." : ""}</pre>
        </div>
      \`).join("");

      const byId = new Map(results.map((r) => [r.entry.id, r.entry]));
      list.querySelectorAll("[data-edit-secret]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const entry = byId.get(btn.dataset.editSecret);
          if (!entry) return;
          const f = $("#secret-form");
          f.id.value = entry.id;
          f.title.value = entry.title;
          f.summary.value = entry.summary || "";
          f.scope.value = entry.scope;
          f.tags.value = (entry.tags || []).join(", ");
          f.content.value = entry.content;
        });
      });
      list.querySelectorAll("[data-del-secret]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          try {
            await api("/api/secret-kb/" + encodeURIComponent(btn.dataset.delSecret), { method: "DELETE" });
            toast("Deleted secret entry");
            await loadSecretKbStatus();
          } catch (err) { toast(err.message, "error"); }
        });
      });
    }

    $("#secret-init-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.password.value !== f.confirm.value) {
        toast("Passwords do not match", "error");
        return;
      }
      try {
        await api("/api/secret-kb/init", {
          method: "POST",
          body: JSON.stringify({
            password: f.password.value,
            autoLockMinutes: Number(f.autoLockMinutes.value) || 0,
          }),
        });
        f.reset();
        toast("Secret KB initialized & unlocked");
        await loadSecretKbStatus();
      } catch (err) { toast(err.message, "error"); }
    });

    $("#secret-unlock-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api("/api/secret-kb/unlock", {
          method: "POST",
          body: JSON.stringify({
            password: f.password.value,
            autoLockMinutes: Number(f.autoLockMinutes.value) || 0,
          }),
        });
        f.password.value = "";
        toast("Secret KB unlocked");
        await loadSecretKbStatus();
      } catch (err) { toast(err.message, "error"); }
    });

    $("#btn-secret-lock").addEventListener("click", async () => {
      try {
        await api("/api/secret-kb/lock", { method: "POST", body: "{}" });
        $("#secret-list").innerHTML = "";
        $("#secret-form").reset();
        toast("Secret KB locked");
        await loadSecretKbStatus();
      } catch (err) { toast(err.message, "error"); }
    });

    $("#btn-toggle-chpw").addEventListener("click", () => {
      const card = $("#secret-chpw-card");
      card.style.display = card.style.display === "none" ? "block" : "none";
    });

    $("#secret-chpw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api("/api/secret-kb/change-password", {
          method: "POST",
          body: JSON.stringify({
            currentPassword: f.currentPassword.value,
            newPassword: f.newPassword.value,
          }),
        });
        f.reset();
        $("#secret-chpw-card").style.display = "none";
        toast("Master password updated & entries re-encrypted");
      } catch (err) { toast(err.message, "error"); }
    });

    $("#secret-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        const body = {
          title: f.title.value.trim(),
          summary: f.summary.value.trim(),
          scope: f.scope.value.trim() || "global",
          tags: f.tags.value.split(",").map((s) => s.trim()).filter(Boolean),
          content: f.content.value,
        };
        if (f.id.value.trim()) body.id = f.id.value.trim();
        await api("/api/secret-kb/upsert", { method: "POST", body: JSON.stringify(body) });
        toast("Secret KB entry encrypted & saved");
        f.reset();
        f.scope.value = "global";
        await loadSecretKbStatus();
      } catch (err) { toast(err.message, "error"); }
    });
    $("#btn-reset-secret").addEventListener("click", () => { $("#secret-form").reset(); $("#secret-form").scope.value = "global"; });
    $("#btn-secret-search").addEventListener("click", () => loadSecretKbEntries().catch((err) => toast(err.message, "error")));
    $("#secret-query").addEventListener("keydown", (e) => { if (e.key === "Enter") loadSecretKbEntries().catch((err) => toast(err.message, "error")); });

    function connectSse() {
      const es = new EventSource("/events");
      es.addEventListener("ready", () => { $("#sse-status").textContent = "connected"; });
      es.onerror = () => { $("#sse-status").textContent = "reconnecting..."; };
      ["agent.registered", "message.published", "task.created", "task.claimed", "task.completed"].forEach((ev) => {
        es.addEventListener(ev, (msg) => {
          const log = $("#event-log");
          if (log.firstElementChild && log.firstElementChild.classList.contains("meta")) {
            log.innerHTML = "";
          }
          const div = document.createElement("div");
          div.className = "item";
          div.innerHTML = '<div class="meta">' + esc(new Date().toLocaleTimeString()) + ' · <strong>' + esc(ev) + '</strong></div><pre class="code">' + esc(msg.data) + '</pre>';
          log.prepend(div);
          while (log.children.length > 25) log.removeChild(log.lastChild);
          loadBus().catch(() => {});
        });
      });
    }

    (async function init() {
      const hash = location.hash.replace("#", "");
      if (["overview", "memory", "kb", "secret-kb", "bus", "logs", "settings"].includes(hash)) switchTab(hash);
      try {
        await Promise.all([loadSettings(), loadMemory(), loadKb(), loadBus(), loadSecretKbStatus(), loadMetrics(), loadInsights(), loadLogs()]);
        connectSse();
      } catch (err) {
        toast("Failed to load hub data: " + err.message, "error");
      }
    })();
  </script>
</body>
</html>`;
}
