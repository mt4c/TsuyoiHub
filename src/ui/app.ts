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
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <span>TsuyoiHub</span>
      <span id="port-badge" class="badge">:---</span>
    </div>
    <nav>
      <button data-tab="overview" class="active">Overview</button>
      <button data-tab="memory">Common Memory</button>
      <button data-tab="kb">Knowledge Base</button>
      <button data-tab="bus">Service Bus</button>
      <button data-tab="settings">App Settings</button>
    </nav>
    <div class="sidebar-footer">
      <div>SSE: <span id="sse-status">connecting...</span></div>
      <div id="home-dir" style="margin-top:4px;"></div>
    </div>
  </aside>

  <main>
    <!-- OVERVIEW -->
    <section id="tab-overview" class="panel active">
      <h1>Dashboard</h1>
      <p class="sub">Local, provider-agnostic hub for shared agent memory, knowledge base, and multi-agent coordination.</p>
      <div class="grid">
        <div class="card"><div class="label">Memory Entries</div><div class="value" id="stat-memory">0</div></div>
        <div class="card"><div class="label">KB Entries</div><div class="value" id="stat-kb">0</div></div>
        <div class="card"><div class="label">Registered Agents</div><div class="value" id="stat-agents">0</div></div>
        <div class="card"><div class="label">Open Tasks</div><div class="value" id="stat-tasks">0</div></div>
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
      if (["overview", "memory", "kb", "bus", "settings"].includes(hash)) switchTab(hash);
      try {
        await Promise.all([loadSettings(), loadMemory(), loadKb(), loadBus()]);
        connectSse();
      } catch (err) {
        toast("Failed to load hub data: " + err.message, "error");
      }
    })();
  </script>
</body>
</html>`;
}
