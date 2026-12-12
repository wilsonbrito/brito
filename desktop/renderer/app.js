const $ = (id) => document.getElementById(id);
// Campo de entrada: editor CodeMirror (Markdown) quando o pacote existe; senão cai no <textarea> original.
// "chat": Enter envia. "editor": Enter quebra a linha e Ctrl/Cmd+Enter envia (preferência guardada no localStorage).
let editorMode = localStorage.getItem("brito.editorMode") === "1";
const composerInput = (() => {
  if (!window.BritoEditor) return $("input");
  $("input").hidden = true; $("editor").hidden = false; $("expand").hidden = false;
  return window.BritoEditor.create($("editor"), { placeholder: $("input").placeholder, mode: editorMode ? "editor" : "chat" });
})();
function applyEditorMode() {
  if (!composerInput.isEditor) return;
  composerInput.setMode(editorMode ? "editor" : "chat");
  $("composer").classList.toggle("editor-mode", editorMode);
  $("expand").classList.toggle("on", editorMode);
  $("send").title = $("send").classList.contains("stop") ? "Interromper" : editorMode ? "Enviar (Ctrl+Enter)" : "Enviar (Enter)";
  localStorage.setItem("brito.editorMode", editorMode ? "1" : "0");
}
function toggleEditorMode() { editorMode = !editorMode; applyEditorMode(); composerInput.focus(); }
const api = window.brito;

let state = { projects: [], sessions: [], activeId: null, settings: { model: "", effort: "", mode: "manual", orch: "", work: "claude", profile: "auto" } };
const rt = new Map(); // sessionId → { busy, backend: "off"|"starting"|"on", usage, approvals: [], questions: [], queue: [] }
const openFolds = new Set();
let filter = "";
let showArchived = false;
let renaming = null; // { host, finish } enquanto um título está em edição: os renders não podem destruir o campo

const runtime = (id) => { if (!rt.has(id)) rt.set(id, { busy: false, backend: "off", usage: null, approvals: [], questions: [], queue: [] }); return rt.get(id); };
const active = () => state.sessions.find((s) => s.id === state.activeId);
const projectOf = (s) => state.projects.find((p) => p.path === s.project);
const uid = () => crypto.randomUUID();

let saveTimer;
const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => api.save(state), 400); };

const ago = (ts) => {
  const m = Math.max(0, (Date.now() - ts) / 60000);
  return m < 1 ? "agora" : m < 60 ? `${Math.floor(m)}min` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
};
const fmtK = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n));
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

// ---------- sessões e projetos ----------
function newSession(projectPath) {
  const p = projectPath ?? projectOf(active() ?? {})?.path ?? state.projects[0].path;
  const s = { id: uid(), project: p, title: "Nova sessão", claudeId: null, updated: Date.now(), items: [], settings: { ...state.settings } };
  state.sessions.unshift(s);
  state.activeId = s.id;
  persist(); renderAll(); composerInput.focus();
}

async function addProject() {
  const dir = await api.pickFolder();
  if (!dir) return;
  if (!state.projects.some((p) => p.path === dir)) state.projects.push({ path: dir, name: dir.split(/[\\/]/).filter(Boolean).pop() ?? dir });
  newSession(dir);
}

const firstOpen = () => state.sessions.filter((s) => !s.archived).sort((a, b) => b.updated - a.updated)[0]?.id ?? null;

function openSession(id) {
  if (!state.sessions.some((s) => s.id === id)) return;
  state.activeId = id;
  persist(); renderAll();
  if (panelId === "changes") refreshPanel(); // o diff é do projeto da sessão aberta
}

/** Encerra o backend do chat; a conversa continua salva e é retomada na próxima mensagem. */
function stopBackend(s) {
  api.stop(s.id);
  closeItems(s);
  rt.delete(s.id);
}

function leaveSession(id) {
  if (state.activeId === id) state.activeId = firstOpen();
  if (!state.activeId) return newSession();
  persist(); renderAll();
}

function deleteSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s || !confirm(`Apagar "${s.title}"? Não dá para desfazer.`)) return;
  stopBackend(s);
  state.sessions = state.sessions.filter((x) => x.id !== id);
  leaveSession(id);
}

function archiveSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  if (s.archived) { s.archived = false; persist(); renderAll(); return; }
  if (runtime(id).busy && !confirm(`"${s.title}" ainda está trabalhando. Interromper e arquivar?`)) return;
  stopBackend(s);
  s.archived = true; s.pinned = false;
  leaveSession(id);
}

function pinSession(id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) return;
  s.pinned = !s.pinned;
  if (s.pinned) s.archived = false;
  persist(); renderAll();
}

/** Troca o conteúdo de `host` por um campo de texto. Enter ou perder o foco salva; Esc ou vazio cancela. */
function startRename(s, host) {
  if (!s || renaming?.host === host) return;
  renaming?.finish(true);
  const input = el("input", "rename");
  input.value = s.title;
  input.maxLength = 120;
  input.setAttribute("aria-label", "Nome da sessão");
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    renaming = null;
    const title = input.value.replace(/\s+/g, " ").trim();
    if (save && title && title !== s.title) { s.title = title; s.renamed = true; persist(); }
    host.textContent = s.title;
    renderTop();
    // o clique que tirou o foco ainda está em curso: recriar a lista agora faria a linha clicada perder o clique
    setTimeout(renderSidebar, 250);
  };
  input.onblur = () => finish(true);
  input.onclick = input.ondblclick = input.oncontextmenu = (e) => e.stopPropagation();
  input.onkeydown = (e) => {
    if (e.isComposing || (e.key !== "Enter" && e.key !== "Escape")) return;
    e.preventDefault(); e.stopPropagation();
    finish(e.key === "Enter");
    composerInput.focus();
  };
  renaming = { host, finish };
  host.replaceChildren(input);
  input.focus(); input.select();
}

function renameInSidebar(id) {
  const row = [...document.querySelectorAll(".sess")].find((r) => r.dataset.id === id);
  if (row) startRename(state.sessions.find((s) => s.id === id), row.querySelector(".t"));
}

function closeMenu() { document.querySelector(".menu")?.remove(); }
function openMenu(x, y, s) {
  closeMenu();
  const m = el("div", "menu");
  const add = (label, fn, cls) => { const b = el("button", cls); b.textContent = label; b.onclick = () => { closeMenu(); fn(s.id); }; m.append(b); };
  add("Renomear", renameInSidebar);
  add(s.pinned ? "Desafixar" : "Fixar", pinSession);
  add(s.archived ? "Desarquivar" : "Arquivar", archiveSession);
  add("Apagar…", deleteSession, "danger");
  document.body.append(m);
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + "px";
  m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + "px";
}

/** Busca no título e no texto de toda a conversa (mensagens, respostas e comandos). */
function matchesSession(s, q) {
  if (s.title.toLowerCase().includes(q)) return true;
  return s.items.some((it) => String(it.text ?? it.msg ?? (it.k === "tool" ? preview(it.name, it.input) : "")).toLowerCase().includes(q));
}

/** Estado visual da sessão: approval (espera você) > busy (rodando) > unread (resposta não lida) > error > idle. */
function sessionStatus(s) {
  const r = runtime(s.id);
  if (r.approvals.length) return ["approval", "Aguardando sua aprovação"];
  if (r.questions.length) return ["approval", "Aguardando sua resposta"];
  if (r.busy) return ["busy", "Executando"];
  if (s.unread) return ["unread", "Resposta nova, ainda não lida"];
  if (s.lastError) return ["error", "A última execução terminou com erro"];
  return ["idle", "Parada"];
}

function sessionRow(s) {
  const [st, stTip] = sessionStatus(s);
  const row = el("div", "sess" + (s.id === state.activeId ? " on" : "") + (st === "unread" ? " unread" : ""), `<span class="st ${st}" title="${stTip}"></span><span class="t"></span><span class="d">${ago(s.updated)}</span><button class="del"></button>`);
  row.dataset.id = s.id;
  const t = row.querySelector(".t"), b = row.querySelector(".del");
  t.textContent = t.title = s.title;
  row.onclick = () => { if (s.id !== state.activeId) openSession(s.id); }; // redesenhar a linha ativa mataria o duplo clique
  row.ondblclick = () => renameInSidebar(s.id);
  row.oncontextmenu = (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY, s); };
  b.textContent = s.archived ? "↩" : "✓";
  b.title = s.archived ? "Desarquivar" : "Arquivar";
  b.ondblclick = (e) => e.stopPropagation();
  b.onclick = (e) => { e.stopPropagation(); archiveSession(s.id); };
  return row;
}

function renderSidebar() {
  if (renaming && renaming.host !== $("title")) return; // o fim da edição redesenha
  const active = state.sessions.find((x) => x.id === state.activeId);
  if (active?.unread) active.unread = false; // abrir a sessão = leu
  const box = $("projects");
  const top = box.scrollTop;
  box.innerHTML = "";
  const q = filter.toLowerCase();
  const found = state.sessions.filter((s) => !q || matchesSession(s, q)).sort((a, b) => b.updated - a.updated);
  const pinned = found.filter((s) => s.pinned && !s.archived);
  if (pinned.length) {
    const g = el("div", "proj", '<div class="proj-h"><span class="pi">◆</span><span>Fixados</span></div>');
    g.append(...pinned.map(sessionRow));
    box.append(g);
  }
  for (const p of state.projects) {
    const list = found.filter((s) => s.project === p.path && !s.archived && !s.pinned);
    if (q && !list.length) continue;
    const g = el("div", "proj");
    if (p.color) g.style.setProperty("--pc", p.color);
    const h = el("div", "proj-h", `<span class="pi"></span><span></span><button class="edit" title="Ícone e cor do projeto">✎</button><button class="add" title="Nova sessão neste projeto">＋</button>`);
    h.children[0].textContent = p.icon || (p.path === state.projects[0].path ? "⌂" : "▤");
    h.children[1].textContent = p.name;
    h.title = p.path;
    h.querySelector(".edit").onclick = (e) => { e.stopPropagation(); openStylePicker(p, e.currentTarget); };
    h.oncontextmenu = (e) => { e.preventDefault(); openStylePicker(p, h.querySelector(".edit")); };
    h.querySelector(".add").onclick = () => newSession(p.path);
    g.append(h);
    g.append(...list.map(sessionRow));
    box.append(g);
  }
  const archived = found.filter((s) => s.archived);
  if (archived.length) {
    const open = showArchived || !!q;
    const g = el("div", "proj");
    const h = el("button", "proj-h arch");
    h.textContent = `${open ? "⌄" : "›"} Arquivados (${archived.length})`;
    h.onclick = () => { showArchived = !showArchived; renderSidebar(); };
    g.append(h);
    if (open) g.append(...archived.map(sessionRow));
    box.append(g);
  }
  box.scrollTop = top;
}

// ---------- conversa ----------
const preview = (name, input) => {
  const i = input ?? {};
  const v = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.query ?? i.symbol ?? i.name ?? i.description ?? "";
  return String(v).replace(/\s+/g, " ").slice(0, 110);
};

function fold(key, summary, bodyEl) {
  const d = el("details", "fold");
  d.dataset.key = key;
  d.open = openFolds.has(key);
  d.ontoggle = () => (d.open ? openFolds.add(key) : openFolds.delete(key));
  const s = el("summary"); s.textContent = summary;
  const b = el("div", "body"); b.append(bodyEl);
  d.append(s, b);
  return d;
}

const bump = (it) => { it.v = (it.v ?? 0) + 1; return it; };
const lc = (n) => String(n ?? "").toLowerCase();
const isEdit = (n) => ["edit_file", "edit"].includes(lc(n));
const isWrite = (n) => ["write_file", "write"].includes(lc(n));

/** Diff simples (sem LCS): o que saiu em vermelho, o que entrou em verde. */
function diffEl(oldS, newS) {
  const d = el("div", "diff");
  const add = (cls, sign, text) => { for (const l of String(text).split("\n")) { const r = el("div", `dl ${cls}`); r.textContent = sign + " " + l; d.append(r); } };
  if (oldS) add("del", "-", oldS);
  add("add", "+", newS);
  return d;
}

function toolEl(t, key) {
  const i = t.input ?? {};
  const file = i.path ?? i.file_path;
  const mark = t.done ? (t.isError ? "✗" : "✓") : "…";
  let detail = null;
  if (isEdit(t.name) && typeof i.new_string === "string") detail = diffEl(i.old_string ?? "", i.new_string);
  else if (isWrite(t.name) && typeof i.content === "string") detail = diffEl("", i.content.length > 6000 ? i.content.slice(0, 6000) + "\n…" : i.content);
  const out = t.output ? (() => { const o = el("div", "out"); o.textContent = t.output.slice(0, 8000); return o; })() : null;
  if (lc(t.name) === "delegate" && i.agent) {
    const info = el("div", "sub");
    info.textContent = `${i.agent}: ${String(i.task ?? "").replace(/\s+/g, " ").slice(0, 400)}`;
    detail = info;
  }
  if (!detail && !out) { const row = el("div", "tool" + (t.isError ? " err" : "")); row.textContent = `${mark} ${t.name} ${preview(t.name, t.input)}`; return row; }
  const body = el("div");
  if (detail) body.append(detail);
  if (out) body.append(out);
  const title = lc(t.name) === "delegate" && i.agent ? `${mark} subagente ${i.agent}` : `${mark} ${t.name} ${file ?? preview(t.name, t.input)}`;
  const d = fold(key, title, body);
  d.classList.add("toolcard"); if (t.isError) d.classList.add("err");
  return d;
}

function textEl(it) {
  const d = el("div", "text", renderMarkdown(it.text));
  const b = el("button", "copy whole"); b.textContent = "copiar"; b.title = "Copiar a resposta inteira"; b.raw = () => it.text;
  d.append(b);
  return d;
}

const nodeCache = new WeakMap(); // item (ou 1º item do grupo) → { ver, node }
const cached = (anchor, ver, build) => {
  const c = nodeCache.get(anchor);
  if (c && c.ver === ver) return c.node;
  const node = build();
  nodeCache.set(anchor, { ver, node });
  return node;
};
const emptyNode = el("div", "empty", "<h1>Brito</h1><div>O que vamos construir?</div>");
const spinNode = el("div", "note spin", "Trabalhando");
const spinLabel = (s) => { const r = runtime(s.id); const run = [...s.items].reverse().find((x) => x.k === "tool" && !x.done); return run ? `Executando ${run.name}` : r.phase || "Trabalhando"; };

function renderMessages() {
  const s = active();
  const box = $("messages");
  const chat = $("chat");
  const atBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  const nodes = [];
  if (!s || !s.items.length) nodes.push(emptyNode);
  else {
    let i = 0;
    while (i < s.items.length) {
      const it = s.items[i];
      const key = `${s.id}:${i}`;
      if (it.k === "user") nodes.push(cached(it, it.v, () => { const d = el("div", "user"); d.textContent = it.text; return d; })), i++;
      else if (it.k === "text") nodes.push(cached(it, it.v, () => textEl(it))), i++;
      else if (it.k === "thinking") nodes.push(cached(it, `${it.v}:${openFolds.has(key)}`, () => { const p = el("div", "out"); p.textContent = it.text; return fold(key, "Pensou", p); })), i++;
      else if (it.k === "tool") {
        const group = [];
        const start = i;
        while (i < s.items.length && s.items[i].k === "tool") group.push(s.items[i++]);
        nodes.push(cached(group[0], group.map((t) => t.v ?? 0).join(",") + `:${group.length}`, () => {
          const body = el("div");
          group.forEach((t, j) => body.append(toolEl(t, `${s.id}:${start + j}`)));
          const running = group.some((t) => !t.done);
          return fold(`${s.id}:${start}`, `${running ? "Executando" : "Executou"} ${group.length} ${group.length === 1 ? "comando" : "comandos"}`, body);
        }));
      } else { nodes.push(cached(it, it.v, () => { const n = el("div", `note ${it.k}`); n.textContent = it.msg; return n; })); i++; }
    }
    if (runtime(s.id).busy) { const l = spinLabel(s); if (spinNode.textContent !== l) spinNode.textContent = l; nodes.push(spinNode); }
  }
  // reconcilia no lugar: nós reaproveitados não são recriados (mantém seleção de texto e scroll)
  nodes.forEach((n, idx) => { if (box.children[idx] !== n) box.insertBefore(n, box.children[idx] ?? null); });
  while (box.children.length > nodes.length) box.lastElementChild.remove();
  if (atBottom) chat.scrollTop = chat.scrollHeight;
}
let renderQueued = false;
const scheduleMessages = () => { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; renderMessages(); }); };

/** Painel fixo com a última lista do todo_write da sessão (Claude CLI manda TodoWrite). */
function renderTodos() {
  const s = active();
  const box = $("todos");
  const last = s && [...s.items].reverse().find((x) => x.k === "tool" && ["todo_write", "todowrite"].includes(lc(x.name)));
  const todos = last?.input?.todos;
  if (!Array.isArray(todos) || !todos.length) { box.hidden = true; return; }
  const done = todos.filter((t) => t.status === "completed").length;
  if (done === todos.length && !runtime(s.id).busy) { box.hidden = true; return; } // tudo pronto: some sozinho
  box.hidden = false;
  box.replaceChildren();
  const h = el("div", "todos-h"); h.textContent = `Tarefas ${done}/${todos.length}`;
  const bar = el("div", "todos-bar"); const fill = el("i"); fill.style.width = `${(done / todos.length) * 100}%`; bar.append(fill);
  box.append(h, bar);
  for (const t of todos) {
    const r = el("div", `todo ${t.status}`);
    r.textContent = `${t.status === "completed" ? "✓" : t.status === "in_progress" ? "▸" : "○"} ${t.content ?? t.activeForm ?? ""}`;
    box.append(r);
  }
}

/** Trabalhando com o campo vazio, o botão interrompe; com texto, põe a mensagem na fila. */
function renderComposer() {
  const s = active();
  const r = s && runtime(s.id);
  const stop = !!r?.busy && !composerInput.value.trim();
  const key = editorMode ? "Ctrl+Enter" : "Enter";
  $("send").textContent = stop ? "■" : "↑";
  $("send").classList.toggle("stop", stop);
  $("send").title = stop ? "Interromper" : r?.busy ? `Enviar quando terminar (${key})` : `Enviar (${key})`;
  $("queue").replaceChildren(...(r?.queue ?? []).map((text, n) => {
    const d = el("div", "queued", '<span class="tag">Na fila</span><span class="t"></span><button title="Remover da fila">✕</button>');
    d.children[1].textContent = text;
    d.children[2].onclick = () => { r.queue.splice(n, 1); renderComposer(); };
    return d;
  }));
}

function renderTop() {
  if (typeof renderSkillsBadge === "function") renderSkillsBadge();
  renderTodos();
  const s = active();
  const r = s && runtime(s.id);
  if (renaming?.host !== $("title")) $("title").textContent = s?.title ?? "Brito";
  renderComposer(); showApproval(); renderAsk();
  $("meta").textContent = s ? projectOf(s)?.path ?? "" : "";
  const set = s?.settings ?? state.settings;
  $("mode").value = set.mode; $("model").value = set.model; $("effort").value = set.effort; $("orch").value = set.orch ?? "";
  { // o seletor "quem escreve" só existe com o Híbrido ligado; fora do padrão (Qwen local) o modo vira "personalizado"
    const w = set.work === "hybrid" ? "hybrid" : "claude";
    $("work").value = w; $("orch").hidden = w !== "hybrid";
    const j = set.judge, custom = (set.orch ?? "") !== "slm" || (set.profile ?? "auto") !== "auto" || (j && (j.on === false || j.model !== "haiku" || j.threshold !== 7 || j.rounds !== 2));
    $("work").options[1].textContent = w === "hybrid" && custom ? "Híbrido (personalizado)" : "Híbrido";
  }
  const b = r?.backend ?? "off";
  const stb = $("st-backend");
  stb.replaceChildren();
  if (b === "on") {
    const dot = el("span", "ok"); dot.textContent = "●";
    stb.append(dot, ` Conectado · ${r?.engine === "api" ? "API" : "assinatura"}`);
    const m = r?.model ? String(r.model).replace(/^claude-/, "") : "";
    if (m) { const c = el("span", "chip"); c.textContent = m; c.title = r.model; stb.append(c); }
    if (r?.chip) { const c = el("span", "chip" + (r.fallback ? " fb" : "")); c.textContent = r.chip; c.title = "Quem está respondendo agora: 💻 nativo roda na sua máquina e não usa tokens; ☁ Claude usa tokens. /fallback mostra detalhes."; stb.append(c); }
  } else if (b === "starting") { const d = el("span", "bad"); d.textContent = "●"; stb.append(d, " Iniciando backend…"); }
  else stb.textContent = "○ Backend parado";
  const full = s ? projectOf(s)?.path ?? "" : "";
  $("st-dir").textContent = full ? "📁 " + (projectOf(s)?.name || full) : "";
  $("st-dir").title = full;
  const u = r?.usage, us = $("st-usage");
  us.replaceChildren();
  if (u) {
    const win = u.contextWindow > 0 ? u.contextWindow : /\[1m\]/i.test(r?.model ?? "") ? 1e6 : 200000;
    const pct = Math.min(100, (u.contextTokens / win) * 100);
    const bar = el("span", "ctx", "<i></i>"); bar.firstChild.style.width = pct + "%";
    if (pct > 80) bar.classList.add("hot");
    bar.title = `Contexto: ${u.contextTokens.toLocaleString("pt-BR")} tokens (~${pct.toFixed(0)}% de ${fmtK(win)})`;
    const t = el("span"); t.textContent = fmtK(u.contextTokens);
    us.append(bar, t);
    const k = u.tokens;
    if (k && (k.input || k.output)) {
      const e = el("span", "tok"); e.textContent = `☁ ↑${fmtK(k.input)} ↓${fmtK(k.output)}`;
      e.title = `Claude (nuvem), nesta sessão: ${k.input.toLocaleString("pt-BR")} tokens enviados (inclui cache de ${(k.cacheRead ?? 0).toLocaleString("pt-BR")}) · ${k.output.toLocaleString("pt-BR")} gerados`;
      us.append(e);
    }
    if (u.slm) {
      const e = el("span", "tok"); e.textContent = `💻 ${u.slm.calls}× ↑${fmtK(u.slm.tokensIn)} ↓${fmtK(u.slm.tokensOut)}`;
      e.title = `SLM local (sem custo): ${u.slm.calls} chamadas, ~${u.slm.tokensIn.toLocaleString("pt-BR")} tokens lidos e ~${u.slm.tokensOut.toLocaleString("pt-BR")} gerados (estimativa)`;
      us.append(e);
    }
    const hy = u.hybrid;
    if (hy && hy.local + hy.escalated + hy.claudeRouted > 0) {
      const e = el("span", "tok"); e.textContent = `⚡ ${hy.local} local · ${hy.escalated + hy.claudeRouted} Claude`;
      e.title = `Híbrido: ${hy.local} respondida(s) pelo modelo local (~${hy.avoidedTokens.toLocaleString("pt-BR")} tokens do Claude evitados, estimativa), ${hy.escalated} escalada(s) após o juiz reprovar, ${hy.claudeRouted} direto ao Claude. Detalhes em Configurações.`;
      us.append(e);
    }
    if (u.costUsd) { const c = el("span", "cost"); c.textContent = `$${u.costUsd.toFixed(2)}`; c.title = "Custo estimado da sessão"; us.append(c); }
  }
}

const ICONS = ["⌂", "▤", "★", "⚙", "⚡", "☕", "✎", "♥", "☀", "☾", "♪", "⚑", "✦", "❖", "☘", "⚓", "📚", "🚀", "🧪", "🎨", "🛠", "💡", "🌱", "🔥"];
const COLORS = ["#8119bd", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#eab308", "#f97316", "#ef4444", "#ec4899", "#64748b"];

/** A cor do projeto da sessão ativa vira o destaque (accent) do app. */
function applyProjectColor() {
  const c = projectOf(active() ?? {})?.color;
  const r = document.documentElement.style;
  if (c) { r.setProperty("--accent", c); r.setProperty("--accent2", c); } else { r.removeProperty("--accent"); r.removeProperty("--accent2"); }
}

function openStylePicker(p, anchor) {
  document.getElementById("style-pop")?.remove();
  const pop = el("div", "style-pop");
  pop.id = "style-pop";
  const set = (patch) => { Object.assign(p, patch); for (const k of Object.keys(patch)) if (!patch[k]) delete p[k]; persist(); renderAll(); pop.remove(); };
  const icons = el("div", "sp-grid");
  for (const i of ICONS) { const b = el("button", "sp-i" + (p.icon === i ? " on" : "")); b.textContent = i; b.onclick = () => set({ icon: i }); icons.append(b); }
  const cols = el("div", "sp-grid");
  for (const c of COLORS) { const b = el("button", "sp-c" + (p.color === c ? " on" : "")); b.style.background = c; b.title = c; b.onclick = () => set({ color: c }); cols.append(b); }
  const custom = el("input"); custom.type = "color"; custom.value = p.color || "#8119bd"; custom.title = "Cor personalizada";
  custom.onchange = () => set({ color: custom.value });
  cols.append(custom);
  const reset = el("button", "btn2"); reset.textContent = "Restaurar padrão"; reset.onclick = () => set({ icon: "", color: "" });
  pop.append(el("div", "sp-t", "Ícone"), icons, el("div", "sp-t", "Cor"), cols, reset);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + "px";
  pop.style.top = Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 8) + "px";
  const close = (e) => { if (!pop.contains(e.target)) { pop.remove(); document.removeEventListener("mousedown", close, true); } };
  setTimeout(() => document.addEventListener("mousedown", close, true));
}

function renderAll() { applyProjectColor(); renderSidebar(); renderMessages(); renderTop(); }

// ---------- backend ----------
const PROTOCOL = 5; // igual a src/desktop/protocol.ts
const note = (s, k, msg) => s.items.push({ k, msg });
const notify = (s, body) => { if (state.notify !== false) api.notify(s.id, s.title, body); };
/** O backend parou: nada na conversa continua "em andamento". */
function closeItems(s) {
  for (const t of s.items) {
    if (t.k === "text" || t.k === "skill") t.open = false;
    if (t.k === "tool" && !t.done) { t.done = true; t.isError = true; bump(t); }
  }
}

/** Consulta ao backend (arquivos, comandos, modelos): resposta chega como evento "result" com o mesmo id. */
const pendingQ = new Map();
function query(sessionId, q, arg, timeout = 4000) {
  return new Promise((resolve) => {
    const id = uid();
    pendingQ.set(id, resolve);
    api.write(sessionId, { t: "query", id, q, arg });
    setTimeout(() => { if (pendingQ.delete(id)) resolve(q === "skills" || q === "symbols" ? null : []); }, timeout);
  });
}
function action(sessionId, op, arg) {
  return new Promise((resolve) => {
    const id = uid();
    pendingQ.set(id, resolve);
    api.write(sessionId, { t: "action", id, op, arg });
    setTimeout(() => { if (pendingQ.delete(id)) resolve({ ok: false, msg: "tempo esgotado" }); }, 60000);
  });
}
let modelsLoaded = false;
async function loadModels(sessionId) {
  if (modelsLoaded) return;
  modelsLoaded = true;
  const m = await query(sessionId, "models");
  const sel = $("model");
  for (const name of m?.profiles ?? []) if (![...sel.options].some((o) => o.value === name)) sel.add(new Option(name, name));
  renderTop();
}

function onEvent(sessionId, ev) {
  const s = state.sessions.find((x) => x.id === sessionId);
  if (!s) return;
  const r = runtime(sessionId);
  switch (ev.t) {
    case "hello": if (ev.protocol !== PROTOCOL) note(s, "warn", `App e CLI desalinhados (protocolo ${PROTOCOL} no app, ${ev.protocol} na CLI): rode \`npm run bundle\` ou atualize o app.`); break;
    case "tree": onTreeEvent(sessionId, ev); return;
    case "treeEstimate": onTreeEstimate(sessionId, ev); return;
    case "route": note(s, "info", ev.text); break;
    case "result": { const f = pendingQ.get(ev.id); pendingQ.delete(ev.id); f?.(ev.data); return; }
    case "ready": r.backend = "on"; r.engine = ev.engine; r.model = ev.model; r.fallback = !!ev.fallback; r.chip = ev.chip; r.endpoint = ev.endpoint ?? null;
      { // o seletor "Escreve o código" reflete o que o backend realmente ligou (ele pode ter recusado) e mostra o Qwen com chave só se estiver configurado
        const o = $("orch").querySelector('option[value="endpoint"]');
        if (o) { o.hidden = o.disabled = !ev.endpointReady; }
        if (typeof ev.work === "string") s.settings.work = ev.work;
        if (typeof ev.orchMode === "string") { s.settings.orch = ev.orchMode; if (s.id === state.activeId) $("orch").value = ev.orchMode; }
      }
      if (s.claudeId !== ev.sessionId) s.claudeId = ev.sessionId; loadModels(sessionId); break;
    case "phase": r.phase = ev.label; break;
    case "turnStart": r.busy = true; r.phase = ""; s.lastError = false; break;
    // os pedaços do mesmo bloco se juntam num item só (streaming); textEnd fecha o bloco
    case "text": { const l = s.items[s.items.length - 1]; if (l?.k === "text" && l.open) { l.text += ev.text; bump(l); } else s.items.push({ k: "text", text: ev.text, open: true }); break; }
    case "textEnd": { const l = s.items[s.items.length - 1]; if (l?.k === "text") l.open = false; break; }
    case "thinking": { const l = s.items[s.items.length - 1]; if (l?.k === "thinking") { l.text += ev.text; bump(l); } else s.items.push({ k: "thinking", text: ev.text }); break; }
    case "toolStart": s.items.push({ k: "tool", id: ev.id, name: ev.name, input: ev.input, done: false }); break;
    case "toolEnd": { const t = s.items.find((x) => x.k === "tool" && x.id === ev.id); if (t) { t.done = true; t.isError = ev.isError; t.output = ev.output; bump(t); } if (sessionId === state.activeId) changesSoon(); break; }
    case "info": break;
    // reflexão pós-turno: "refletindo…" vira o resultado (cartão com nota por skill); o botão Skills mostra as pendentes
    case "skill": {
      const open = [...s.items].reverse().find((x) => x.k === "skill" && x.open);
      if (ev.phase === "reflecting") { if (!open) s.items.push({ k: "skill", msg: "✦ refletindo sobre a tarefa para extrair skills…", open: true }); break; }
      const msgs = (ev.notes ?? []).map((n) => "✦ " + n);
      if (open) { open.open = false; open.msg = msgs.shift() ?? ""; bump(open); }
      for (const m of msgs) s.items.push({ k: "skill", msg: m });
      r.pendingSkills = ev.pending ?? 0;
      renderSkillsBadge();
      if (panelId === "skills" && sessionId === state.activeId) refreshPanel();
      break;
    }
    case "warn": case "error": if (ev.t === "error") s.lastError = true; note(s, ev.t, ev.msg); break;
    case "approval":
      if (ev.plan === "") ev.plan = s.items.findLast((x) => x.k === "text")?.text ?? ""; // o claude às vezes só escreve o plano na conversa
      r.approvals.push(ev);
      notify(s, ev.plan !== undefined ? "O plano está pronto para sua revisão." : "Precisa da sua permissão para continuar.");
      break;
    case "question": r.questions.push(ev); notify(s, ev.question); break;
    case "idle": settle(s); break;
    case "turnEnd": s.updated = Date.now(); if (sessionId !== state.activeId) s.unread = true; break;
    case "usage": r.usage = { contextTokens: ev.contextTokens, costUsd: ev.costUsd, contextWindow: ev.contextWindow, tokens: ev.usage, slm: ev.slm, hybrid: ev.hybrid }; r.model = ev.model; r.fallback = !!ev.fallback; r.chip = ev.chip; if (ev.sessionId) s.claudeId = ev.sessionId; break;
    case "closed": r.backend = "off"; if (r.busy || (ev.code && ev.code !== 0)) note(s, "warn", `O backend encerrou${ev.code ? ` (código ${ev.code})` : ""}. Envie outra mensagem para reconectar; a conversa é retomada.${ev.stderr ? `\n${ev.stderr}` : ""}`); r.busy = r.stopping = false; r.approvals = []; r.questions = []; r.chatTree = null; restoreQueue(s); closeItems(s); break;
  }
  persist();
  if (ev.t !== "text" && ev.t !== "thinking") renderSidebar();
  if (sessionId === state.activeId) { scheduleMessages(); if (ev.t !== "text" && ev.t !== "thinking") renderTop(); }
}

async function ensureBackend(s) {
  const r = runtime(s.id);
  if (r.backend === "on") return true;
  r.backend = "starting"; renderTop();
  const res = await api.start(s.id, projectOf(s).path, s.claudeId);
  if (rt.get(s.id) !== r) return false; // arquivado ou apagado enquanto abria: o encerramento não é um erro
  if (!res.ok) { r.backend = "off"; note(s, "error", res.error); return false; }
  r.backend = "on";
  api.write(s.id, { t: "config", ...s.settings });
  return true;
}

/** Abre o backend para entregar uma mensagem; false se não abriu, ou se o chat foi interrompido ou encerrado nesse meio-tempo. */
async function backendFor(s) {
  const r = runtime(s.id);
  const ok = await ensureBackend(s);
  if (rt.get(s.id) !== r) return false; // arquivado ou apagado enquanto o backend abria
  if (ok && !r.stopping) return true;
  if (ok) note(s, "warn", "⏹ interrompido");
  r.busy = r.stopping = false;
  restoreQueue(s);
  persist(); renderAll();
  return false;
}

function sendMessage(text) {
  const s = active();
  if (!s) return;
  return sendMessageTo(s, text);
}
async function sendMessageTo(s, text) {
  if (!text.trim()) return;
  const r = runtime(s.id);
  if (r.busy) { r.queue.push(text); renderComposer(); return; }
  deliver(s, text);
}

async function deliver(s, text) {
  if (/^\/arvore(\s|$)/.test(text.trim())) return runTreeCommand(s, text.trim());
  const r = runtime(s.id);
  s.items.push({ k: "user", text });
  if (!s.renamed && s.title === "Nova sessão") s.title = text.replace(/\s+/g, " ").slice(0, 48);
  s.archived = false;
  s.updated = Date.now();
  r.busy = true; r.stopping = false;
  persist(); renderAll();
  if (await backendFor(s)) api.write(s.id, { t: "send", text });
}

/** O pedido acabou de vez: sai a próxima mensagem da fila ou, sem fila, o aviso de que terminou. */
function settle(s) {
  const r = runtime(s.id);
  const stopped = r.stopping;
  r.busy = r.stopping = false; r.approvals = []; r.questions = []; r.phase = "";
  if (s.id === state.activeId) changesSoon();
  const next = r.queue.shift();
  if (next !== undefined) { deliver(s, next); return; }
  if (stopped) return;
  const last = s.items.findLast((x) => ["text", "error"].includes(x.k));
  notify(s, last?.k === "text" ? last.text.replace(/\s+/g, " ").slice(0, 140) : last ? "Parou com erro." : "Terminou.");
}

/** Ao interromper (ou se o backend cair) a fila volta para o campo, em vez de sair sozinha ou se perder. */
function restoreQueue(s) {
  const r = runtime(s.id);
  if (!r.queue.length || s.id !== state.activeId) return; // em outro chat fica na fila, visível ao abrir
  composerInput.value = [...r.queue, composerInput.value].filter(Boolean).join("\n\n");
  r.queue = [];
  autosize();
}

function interrupt() {
  const s = active();
  runtime(s.id).stopping = true;
  restoreQueue(s);
  api.write(s.id, { t: "abort" });
  renderTop();
}

// ---------- aprovação ----------
let approvalKey = ""; // só redesenha quando muda o pedido
function showApproval() {
  const s = active();
  const first = s && runtime(s.id).approvals[0];
  const a = first && first.plan === undefined ? first : null; // o plano tem cartão próprio (renderAsk)
  const key = a?.id ?? "";
  if (key === approvalKey) return;
  approvalKey = key;
  $("modal").hidden = !a;
  if (a) {
    $("allow-session").hidden = $("allow-project").hidden = !!a.force; // plano/skill sempre perguntam
    // linhas "- x"/"+ x" do describe de edit_file viram diff colorido
    const box = $("modal-text");
    box.replaceChildren();
    for (const l of a.text.split("\n")) {
      const d = el("div", /^\s*-\s/.test(l) ? "dl del" : /^\s*\+\s/.test(l) ? "dl add" : "");
      d.textContent = l || " ";
      box.append(d);
    }
    // quem está digitando não pode aprovar sem querer com o próximo Enter
    if (!document.activeElement?.matches("input, textarea, [contenteditable=true]")) $("allow").focus();
  }
}
function answer(allow, scope) {
  const s = active();
  const a = runtime(s.id).approvals.shift();
  if (a) api.write(s.id, { t: "approve", id: a.id, allow, ...(scope && !a.force ? { scope } : {}) });
  showApproval(); renderAsk();
  renderSidebar();
}

// ---------- perguntas e plano (cartão acima do campo) ----------
let askKey = ""; // idem: recriar o cartão a cada evento perderia as opções marcadas
function renderAsk() {
  const s = active();
  const r = s && runtime(s.id);
  const q = r?.questions[0];
  const plan = !q && r?.approvals[0]?.plan !== undefined ? r.approvals[0] : null;
  const key = (q ?? plan)?.id ?? "";
  if (key === askKey) return;
  askKey = key;
  const box = $("ask");
  box.replaceChildren();
  box.hidden = !key;
  document.querySelector("footer").classList.toggle("asking", !!key); // fica por cima de um painel aberto
  if (!key) return;
  const title = el("div", "q");
  title.textContent = q ? q.question : "O plano está pronto. Posso executar?";
  const row = el("div", "row");
  const add = (label, fn, cls) => { const b = el("button", cls); b.textContent = label; b.onclick = fn; row.append(b); };
  box.append(title);
  if (q) {
    const picked = new Set();
    for (const o of q.options) {
      const b = el("button", "opt", "<span></span><small></small>");
      b.children[0].textContent = o.label; b.children[1].textContent = o.description ?? "";
      b.onclick = () => {
        if (!q.multi) return answerQuestion(o.label);
        picked.has(o.label) ? picked.delete(o.label) : picked.add(o.label);
        b.classList.toggle("on", picked.has(o.label));
      };
      box.append(b);
    }
    const h = el("span", "hint"); h.textContent = q.multi ? "Escolha uma ou mais, ou digite a resposta abaixo" : "Ou digite a resposta abaixo"; row.append(h);
    add("Pular", () => answerQuestion(null));
    if (q.multi) add("Responder", () => { if (picked.size) answerQuestion(q.options.map((o) => o.label).filter((l) => picked.has(l)).join(", ")); }, "primary");
  } else {
    if (plan.plan) box.append(el("div", "text plan", renderMarkdown(plan.plan)));
    add("Pedir ajustes", () => { answer(false); composerInput.focus(); submit(); }); // o que já estiver escrito vai como o ajuste
    add("Aprovar", () => {
      // o backend sai do modo plano ao aprovar: o seletor e a próxima abertura têm de acompanhar
      if (s.settings.mode === "plan") s.settings.mode = "manual";
      if (state.settings.mode === "plan") state.settings.mode = "manual";
      if (plan.plan && !s.items.some((x) => x.text === plan.plan)) s.items.push({ k: "text", text: `**Plano aprovado**\n\n${plan.plan}`, open: false });
      answer(true); persist(); renderAll();
    }, "primary");
  }
  box.append(row);
}
function answerQuestion(text) {
  const s = active();
  const q = runtime(s.id).questions.shift();
  if (!q) return;
  api.write(s.id, { t: "answer", id: q.id, text });
  note(s, "qa", `${q.question}\n→ ${text ?? "(sem resposta)"}`);
  persist(); renderAll(); composerInput.focus();
}

// ---------- ligações ----------
// ---------- paleta "/" (comandos e skills) e "@" (arquivos) ----------
const LOCAL_CMDS = [
  { name: "arvore", description: "árvore de perguntas e respostas sobre os arquivos do projeto", kind: "builtin" },
  { name: "clear", description: "limpa a conversa", kind: "builtin" },
  { name: "diagnostico", description: "onde o tempo dos últimos turnos foi (roteamento, modelo, tools, reflexão)", kind: "builtin" },
  { name: "fallback", description: "estado do fallback Claude → modelo local", kind: "builtin" },
  { name: "help", description: "lista os comandos", kind: "builtin" },
];
const pop = { items: [], idx: 0, from: 0, kind: "" };
function closePop() { $("pop").hidden = true; pop.items = []; }
function drawPop() {
  const box = $("pop");
  box.replaceChildren();
  pop.items.forEach((it, i) => {
    const row = el("div", "opt" + (i === pop.idx ? " on" : ""));
    const n = el("span", "n"); n.textContent = pop.kind === "/" ? "/" + it.name : it.name ?? it;
    row.append(n);
    if (it.description) { const d = el("span", "d"); d.textContent = it.description; row.append(d); }
    row.onmousedown = (e) => { e.preventDefault(); pop.idx = i; acceptPop(); };
    box.append(row);
  });
  box.hidden = !pop.items.length;
  box.querySelector(".on")?.scrollIntoView({ block: "nearest" });
}
function acceptPop() {
  const it = pop.items[pop.idx];
  if (!it) return;
  const inp = composerInput;
  const ins = pop.kind === "/" ? `/${it.name} ` : `@${it} `;
  inp.value = inp.value.slice(0, pop.from) + ins + inp.value.slice(inp.selectionStart);
  inp.selectionStart = inp.selectionEnd = pop.from + ins.length;
  closePop(); autosize(); inp.focus();
}
let popSeq = 0;
async function updatePop() {
  const inp = composerInput;
  const before = inp.value.slice(0, inp.selectionStart);
  const at = before.match(/(?:^|\s)@([^\s@]*)$/);
  const sl = before.match(/^\/([^\s/]*)$/);
  const s = active();
  if (!s || (!at && !sl)) return closePop();
  const seq = ++popSeq;
  pop.kind = at ? "@" : "/";
  pop.from = before.length - (at ? at[1].length + 1 : sl[1].length + 1);
  const arg = (at ? at[1] : sl[1]).toLowerCase();
  let items;
  if (sl && runtime(s.id).backend !== "on") items = LOCAL_CMDS.filter((c) => c.name.includes(arg)); // sem subir o backend só para listar
  else {
    if (!(await ensureBackend(s))) return closePop();
    items = await query(s.id, at ? "files" : "commands", arg);
  }
  if (seq !== popSeq) return; // chegou resposta mais velha
  pop.items = (items ?? []).slice(0, 30); pop.idx = 0; drawPop();
}

const hist = []; let histPos = -1;
async function clearSession() {
  const s = active();
  if (!s) return;
  s.items = []; if (!s.renamed) s.title = "Nova sessão"; s.claudeId = null;
  if (runtime(s.id).backend === "on") api.write(s.id, { t: "reset" });
  persist(); renderAll();
}
$("send").onclick = () => {
  const s = active();
  if (s && runtime(s.id).busy && !composerInput.value.trim()) return interrupt();
  submit();
};
function submit() {
  const s = active();
  const t = composerInput.value, cmd = t.trim();
  if (!s || !cmd) return; // Enter com o campo vazio nunca interrompe
  const r = runtime(s.id);
  if (cmd === "/clear" && r.busy) { note(s, "warn", "Espere terminar (ou interrompa) antes de limpar a conversa."); return renderAll(); }
  composerInput.value = ""; autosize();
  hist.push(t); histPos = -1;
  if (cmd === "/clear") return clearSession();
  if (cmd === "/help") {
    note(s, "info", "/ abre comandos e skills · /arvore [--slm|--hibrido|--claude|--demo] [--gens 1-3] pergunta · @ procura arquivos do projeto · arraste ou cole (Ctrl+V) arquivos e imagens no campo · ↑/↓ histórico · Enter com o Brito trabalhando põe a mensagem na fila · Esc interrompe · Ctrl+N nova sessão · clique no título para renomear · /clear limpa · /fallback mostra o motor");
    persist(); return renderAll();
  }
  if (r.questions.length) answerQuestion(cmd); // com pergunta aberta, o texto é a resposta
  else sendMessage(t);
  renderComposer();
}
composerInput.addEventListener("keydown", (e) => {
  const inp = e.target;
  if (!$("pop").hidden) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { pop.idx = (pop.idx + (e.key === "ArrowDown" ? 1 : pop.items.length - 1)) % pop.items.length; drawPop(); e.preventDefault(); return; }
    if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey && !e.isComposing)) { acceptPop(); e.preventDefault(); return; }
    if (e.key === "Escape") { closePop(); e.preventDefault(); return; }
  }
  if (e.key === "Enter" && !e.isComposing && (editorMode ? e.ctrlKey || e.metaKey : !e.shiftKey)) { e.preventDefault(); submit(); }
  else if (e.key === "Escape") { const s = active(); if (s && runtime(s.id).busy) interrupt(); }
  else if (!editorMode && e.key === "ArrowUp" && hist.length && !inp.value.slice(0, inp.selectionStart).includes("\n")) {
    histPos = histPos < 0 ? hist.length - 1 : Math.max(0, histPos - 1);
    inp.value = hist[histPos]; autosize(); e.preventDefault();
  } else if (!editorMode && e.key === "ArrowDown" && histPos >= 0) {
    histPos++; inp.value = histPos >= hist.length ? "" : hist[histPos]; if (histPos >= hist.length) histPos = -1; autosize(); e.preventDefault();
  }
});
// botão "copiar" dos blocos de código (delegação: a CSP não permite onclick inline)
$("messages").addEventListener("click", (e) => {
  const b = e.target.closest?.(".copy");
  if (!b) return;
  navigator.clipboard.writeText(b.raw?.() ?? b.parentElement.querySelector("code").textContent);
  b.textContent = "copiado"; setTimeout(() => (b.textContent = "copiar"), 1200);
});
const autosize = () => { const i = composerInput; if (i.isEditor) return; i.style.height = "auto"; i.style.height = Math.min(i.scrollHeight, 220) + "px"; };
composerInput.addEventListener("input", () => { autosize(); renderComposer(); updatePop(); });
composerInput.addEventListener("blur", () => setTimeout(closePop, 100));
// arrastar arquivos para o campo vira @caminho (o agente os lê com as ferramentas)
const comp = $("composer");
comp.addEventListener("dragover", (e) => { e.preventDefault(); comp.classList.add("drop"); });
comp.addEventListener("dragleave", () => comp.classList.remove("drop"));
const insertPaths = (paths) => {
  if (!paths.length) return;
  const inp = composerInput;
  inp.value += (inp.value && !/\s$/.test(inp.value) ? " " : "") + paths.map((p) => "@" + (/\s/.test(p) ? `"${p}"` : p)).join(" ") + " ";
  autosize(); inp.focus();
};
comp.addEventListener("drop", (e) => {
  e.preventDefault(); comp.classList.remove("drop");
  insertPaths([...(e.dataTransfer?.files ?? [])].map((f) => api.pathOf(f)).filter(Boolean));
});
// Ctrl+V com arquivo ou imagem na área de transferência: arquivo copiado no Explorer/Finder vira @caminho; captura de
// tela (sem caminho no disco) é salva numa pasta temporária. Texto comum segue o fluxo normal do campo.
composerInput.addEventListener("paste", async (e) => {
  const files = [...(e.clipboardData?.files ?? [])];
  if (!files.length) return;
  e.preventDefault();
  const paths = [], errors = [];
  for (const f of files) {
    let p = api.pathOf(f);
    if (!p) {
      const r = await api.savePasted(f.name, f.type, await f.arrayBuffer());
      if (r.ok) p = r.path; else errors.push(r.error);
    }
    if (p) paths.push(p);
  }
  insertPaths(paths);
  const s = active();
  if (errors.length && s) { note(s, "error", "Não consegui colar: " + errors.join("; ")); persist(); renderAll(); }
});
$("expand").onclick = toggleEditorMode;
document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "e") { e.preventDefault(); toggleEditorMode(); } });
applyEditorMode();
$("title").onclick = () => startRename(active(), $("title"));
document.addEventListener("mousedown", (e) => { if (!e.target.closest(".menu")) closeMenu(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
window.addEventListener("blur", closeMenu);
$("new-session").onclick = () => newSession();
$("add-project").onclick = addProject;
$("search").oninput = (e) => { filter = e.target.value; renderSidebar(); };
$("allow").onclick = () => answer(true);
$("allow-session").onclick = () => answer(true, "session");
$("allow-project").onclick = () => answer(true, "project");
$("deny").onclick = () => answer(false);
document.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "n") { e.preventDefault(); newSession(); } });
for (const k of ["mode", "model", "effort", "orch", "work"]) {
  $(k).onchange = (e) => {
    const s = active();
    if (!s) return;
    s.settings[k] = e.target.value;
    state.settings = { ...s.settings };
    if (k === "work" && e.target.value === "hybrid" && !s.settings.orch) s.settings.orch = "slm"; // o pacote Híbrido escreve no Qwen local
    if (runtime(s.id).backend === "on") api.write(s.id, { t: "config", ...(k === "work" ? { work: s.settings.work, orch: s.settings.orch } : { [k]: e.target.value }) });
    persist(); if (k === "work" || k === "orch") renderTop();
  };
}

(async function init() {
  const env = await api.env();
  const saved = await api.load();
  if (saved) state = { ...state, ...saved };
  if (!state.projects.length) state.projects.push({ path: env.home, name: "Home" });
  // Sessões de uma execução anterior não têm backend vivo; marca ferramentas penduradas como interrompidas.
  for (const s of state.sessions) { s.settings ??= { ...state.settings }; for (const t of s.items) { if (t.k === "text") t.open = false; if (t.k === "tool" && !t.done) { t.done = true; t.isError = true; } } }
  api.onEvent(onEvent);
  api.onOpen(openSession);
  if (!env.cli) $("st-backend").textContent = "dist/cli.bundle.mjs não encontrado: rode `npm run bundle`.";
  if (!state.sessions.some((s) => s.id === state.activeId)) state.activeId = firstOpen();
  if (!state.activeId) return newSession();
  renderAll();
})();
