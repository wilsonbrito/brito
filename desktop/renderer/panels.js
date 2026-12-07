// Painéis Skills / Agentes / Grafo / Memória. Usa query/action/ensureBackend do app.js (mesmo escopo global).
const PANELS = { skills: "Skills", agents: "Agentes", graph: "Grafo de código", memory: "Memória", files: "Arquivos", changes: "Alterações", tree: "Árvore de respostas", treeviz: "Árvore visual (beta)", settings: "Configurações" };
let panelId = null, panelTimer;
const txt = (tag, cls, s) => { const e = el(tag, cls); e.textContent = s ?? ""; return e; };
const btn = (label, fn) => { const b = txt("button", "btn2", label); b.onclick = fn; return b; };

/** Botão Skills com o nº de propostas pendentes da sessão ativa (vem do evento `skill` e do painel). */
function renderSkillsBadge() {
  const b = document.querySelector('#panel-btns button[data-panel="skills"]');
  const s = active();
  const n = s ? runtime(s.id).pendingSkills ?? 0 : 0;
  if (b) { b.textContent = n ? `Skills (${n})` : "Skills"; b.classList.toggle("pend", n > 0); }
}

async function openPanel(id) {
  const s = active();
  if (!s) return;
  panelId = id;
  $("panel").hidden = false;
  $("panel-tabs").textContent = PANELS[id];
  if (id === "files") renderFileTabs();
  $("panel-q").value = "";
  $("panel-q").style.display = id === "agents" || id === "files" || id === "changes" || id === "settings" || id === "tree" || id === "treeviz" ? "none" : "";
  $("panel-q").placeholder = id === "skills" ? "Filtrar skills…" : id === "graph" ? "Buscar símbolo…" : "Buscar notas…";
  document.querySelectorAll("#panel-btns button").forEach((b) => b.classList.toggle("on", b.dataset.panel === id));
  $("panel-body").replaceChildren(txt("div", "pmsg", "Carregando…"));
  document.getElementById("settings-btn").classList.toggle("on", id === "settings");
  if (id === "files" || id === "changes" || id === "treeviz") return refreshPanel(); // só olham estado local: não precisa do backend
  if (!(await ensureBackend(s))) return $("panel-body").replaceChildren(txt("div", "pmsg", "Backend indisponível."));
  refreshPanel();
}
function closePanel() { $("panel").hidden = true; panelId = null; document.querySelectorAll("#panel-btns button").forEach((b) => b.classList.remove("on")); $("settings-btn").classList.remove("on"); }

async function refreshPanel() {
  const s = active(), id = panelId, q = $("panel-q").value.trim();
  if (!s || !id) return;
  const body = $("panel-body");
  let nodes;
  try {
    if (id === "skills") nodes = await skillsView(s, q);
    else if (id === "agents") nodes = await agentsView(s);
    else if (id === "files") nodes = pv.tab === "project" ? await projectView(s) : changedView(s);
    else if (id === "changes") nodes = await changesView(s);
    else if (id === "tree") nodes = await treeView(s);
    else if (id === "treeviz") nodes = await treeVizView();
    else if (id === "settings") nodes = [...(await versionView()), ...notifyView(), ...(await settingsView(s))];
    else if (id === "graph") nodes = await graphView(s, q);
    else nodes = await memoryView(s, q);
  } catch (e) { nodes = [txt("div", "pmsg", `Erro: ${e?.message ?? e}`)]; }
  body.classList.toggle("wide", (id === "files" && pv.tab === "project") || id === "treeviz");
  if (panelId === id) body.replaceChildren(...nodes);
}

async function skillsView(s, q) {
  const d = await query(s.id, "skills", "");
  if (!d) return [txt("div", "pmsg", "Sem resposta do backend.")];
  const out = [];
  runtime(s.id).pendingSkills = d.pending.length; renderSkillsBadge();
  const act = async (op, name) => { const r = await action(s.id, op, name); note(s, r.ok ? "info" : "error", r.msg); renderMessages(); refreshPanel(); };
  if (d.pending.length) {
    out.push(txt("div", "sec2", `PROPOSTAS PENDENTES (${d.pending.length})`));
    for (const p of d.pending) {
      const c = el("div", "card2"); const h = el("div", "h");
      h.append(txt("b", "", p.name), txt("span", "tag pend", "pendente · " + p.scope), btn("Rejeitar", () => act("skill.reject", p.name)), btn("Aprovar", () => act("skill.approve", p.name)));
      c.append(h, txt("div", "sub2", p.description));
      if (p.reason) c.append(txt("div", "sub2", "motivo: " + p.reason));
      out.push(c);
    }
  }
  out.push(txt("div", "sec2", "SKILLS"));
  for (const k of d.active.filter((k) => !q || (k.name + k.description).toLowerCase().includes(q.toLowerCase()))) {
    const c = el("div", "card2"); const h = el("div", "h");
    h.append(txt("b", "", (k.invoke === "manual" ? "/" : "") + k.name), txt("span", "tag", k.builtin ? "embutida" : k.scope), txt("span", "tag", `${k.uses} usos`));
    if (k.status !== "active") h.append(txt("span", "tag pend", k.status));
    const bodyBox = el("div");
    h.append(btn("Ver", async () => {
      if (bodyBox.firstChild) return bodyBox.replaceChildren();
      const full = await query(s.id, "skill", k.name);
      if (full?.body) bodyBox.append(txt("pre", "", full.body));
    }));
    if (k.invoke === "manual") h.append(btn("Usar", () => { closePanel(); composerInput.value = `/${k.name} `; composerInput.focus(); }));
    if (!k.builtin && k.scope === "project") h.append(btn("Tornar global", () => act("skill.promote", k.name)));
    if (!k.builtin) h.append(btn("Remover", () => confirm(`Remover a skill ${k.name}? Ela vai para a lixeira.`) && act("skill.delete", k.name)));
    c.append(h, txt("div", "sub2", k.description), bodyBox);
    out.push(c);
  }
  return out.length ? out : [txt("div", "pmsg", "Nenhuma skill ainda.")];
}

/** Edições e criações de arquivo da sessão, agregadas por caminho (lidas das chamadas de ferramenta). */
function changedFiles(s) {
  const map = new Map();
  for (const t of s.items) {
    if (t.k !== "tool" || t.isError) continue;
    const i = t.input ?? {};
    const file = i.path ?? i.file_path;
    if (!file || !(isEdit(t.name) || isWrite(t.name))) continue;
    if (!map.has(file)) map.set(file, []);
    map.get(file).push(t);
  }
  return map;
}
function changedView(s) {
  const map = changedFiles(s);
  if (!map.size) return [txt("div", "pmsg", "Nenhum arquivo alterado nesta sessão ainda.")];
  return [...map].map(([file, edits]) => {
    const c = el("div", "card2"); const h = el("div", "h");
    const body = el("div");
    h.append(txt("b", "", file), txt("span", "tag", `${edits.length} ${edits.length === 1 ? "alteração" : "alterações"}`),
      btn("Abrir", () => openFilePreview(file)),
      btn("Ver diffs", () => { if (body.firstChild) return body.replaceChildren(); for (const t of edits) body.append(isEdit(t.name) ? diffEl(t.input.old_string ?? "", t.input.new_string ?? "") : diffEl("", String(t.input.content ?? "").slice(0, 6000))); }));
    c.append(h, body);
    return c;
  });
}

/** "2h 05min" / "3d 4h" até o ISO dado. */
function resetIn(iso) {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.round((t - Date.now()) / 60000));
  if (min < 60) return `${min}min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}min`;
  return `${Math.floor(min / 1440)}d ${Math.floor((min % 1440) / 60)}h`;
}
const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n ?? 0));
function meterCard(title, percent, detail) {
  const c = el("div", "card2"), h = el("div", "h");
  h.append(txt("b", "", title), txt("span", "tag", `${Math.round(percent)}%`));
  const bar = el("div", "meter"), fill = el("i", percent >= 90 ? "hot" : percent >= 70 ? "warn" : "");
  fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  bar.append(fill);
  c.append(h, bar);
  if (detail) c.append(txt("div", "sub2", detail));
  return c;
}

/** Seção VERSÃO: versão instalada, busca de atualização e, havendo uma nova, o botão que baixa e aplica. */
let upd = null; // último resultado de brito.update.check
function renderUpdateBadge() {
  const b = $("update-badge");
  b.hidden = !upd?.available;
  if (upd?.available) b.textContent = `⬆ Nova versão ${upd.latest}`;
}
async function checkUpdate(force) {
  upd = await window.brito.update.check(force);
  renderUpdateBadge();
  return upd;
}
async function versionView() {
  const cur = (await window.brito.env()).version ?? "?";
  const out = [txt("div", "sec2", "VERSÃO")];
  const c = el("div", "card2"), h = el("div", "h"), sub = txt("div", "sub2", "");
  h.append(txt("b", "", `Brito ${cur}`));
  const show = (u) => {
    if (!u) return;
    sub.replaceChildren();
    if (!u.ok) return void (sub.textContent = `Não consegui verificar: ${u.error}`);
    if (!u.available) return void (sub.textContent = "Você está na versão mais recente.");
    sub.textContent = `Nova versão ${u.latest} disponível.`;
    if (u.notes) { const pre = el("pre"); pre.textContent = u.notes.slice(0, 1500); sub.append(pre); }
    if (!u.asset) { sub.append(txt("div", "", "Não há instalador para este sistema."), btn("Abrir página da versão", () => window.brito.update.openPage())); return; }
    const go = btn(u.platform === "win32" ? "Atualizar agora" : "Baixar atualização", async () => {
      go.disabled = true;
      window.brito.update.onProgress(({ received, total }) => { go.textContent = total ? `Baixando… ${Math.round((received / total) * 100)}%` : "Baixando…"; });
      go.textContent = "Baixando…";
      const r = await window.brito.update.install();
      if (!r.ok) { go.disabled = false; go.textContent = "Tentar de novo"; sub.append(txt("div", "", `Falhou: ${r.error}`)); return; }
      go.textContent = r.action === "restarting" ? "Reiniciando…" : "Baixado";
      if (r.action === "opened") sub.append(txt("div", "", "O instalador foi aberto: arraste o Brito para a pasta Aplicativos e abra-o de novo."));
      if (r.action === "revealed") sub.append(txt("div", "", "Baixado em Downloads: extraia o .tar.gz e rode ./install.sh dentro da pasta."));
    });
    go.style.marginLeft = "0"; sub.append(go);
  };
  h.append(btn("Buscar atualização", async (e) => { e.target.disabled = true; e.target.textContent = "Buscando…"; show(await checkUpdate(true)); e.target.disabled = false; e.target.textContent = "Buscar atualização"; }));
  c.append(h, sub); out.push(c);
  show(upd);
  return out;
}

// Endpoint próprio (Qwen com chave). A chave só é digitada aqui, vai direto ao processo principal e o campo é limpo: ela
// nunca entra no estado da interface (que é gravado em disco) nem volta do backend.
function endpointView(s) {
  const out = [txt("div", "sec2", "QWEN COM CHAVE (SEU SERVIDOR) · OPCIONAL")];
  const c = el("div", "card2");
  const cur = runtime(s.id).endpoint;
  const msg = txt("div", "sub2", "");
  if (cur) {
    c.append(txt("div", "", `✓ ${cur.label} · ${cur.host}`),
      txt("div", "sub2", "A chave está guardada cifrada pelo sistema. Já dá para escolher este Qwen em “Escreve o código”."));
    const rm = btn("Remover", async (e) => {
      if (!confirm("Remover o endpoint e a chave guardada?")) return;
      e.target.disabled = true; const r = await window.brito.endpoint.remove(s.id);
      note(s, r.ok ? "info" : "error", r.msg); renderMessages(); refreshPanel();
    });
    c.append(rm);
  } else {
    c.append(txt("div", "sub2", "Para o Qwen escrever código num servidor seu (compatível com a API da OpenAI). Sem isso, use o Claude ou o Qwen3-4B nativo."));
  }
  const field = (label, ph, type = "text") => { const i = el("input"); i.type = type; i.placeholder = ph; i.autocomplete = "off"; i.spellcheck = false; i.style.cssText = "width:100%;margin-top:6px;box-sizing:border-box"; i.setAttribute("aria-label", label); return i; };
  const name = field("Nome", "Nome (ex.: Qwen Oracle)"), url = field("Endereço", "Endereço (ex.: https://servidor/v1)"), model = field("Modelo", "Nome do modelo no servidor"), key = field("Chave", cur ? "Nova chave (para trocar)" : "Chave (token)", "password");
  const save = btn(cur ? "Testar e trocar" : "Testar e salvar", async (e) => {
    const b = e.target; b.disabled = true; b.textContent = "Testando…"; msg.textContent = "";
    const r = await window.brito.endpoint.save(s.id, { label: name.value, baseURL: url.value, model: model.value, key: key.value });
    key.value = ""; // a chave não fica na tela nem na memória da interface
    b.disabled = false; b.textContent = cur ? "Testar e trocar" : "Testar e salvar";
    if (!r.ok) { msg.textContent = "✗ " + r.msg; return; }
    note(s, "info", `Endpoint configurado: ${r.msg}${r.persisted ? "" : " (sem cofre do sistema: a chave vale só até fechar o app)"}`);
    renderMessages(); refreshPanel();
  });
  c.append(name, url, model, key, msg, save);
  out.push(c);
  return out;
}

/** Avisos do sistema quando o Brito termina ou precisa de você e a janela não está em foco. */
function notifyView() {
  const c = el("label", "card2 check"), i = el("input");
  i.type = "checkbox"; i.checked = state.notify !== false;
  i.onchange = () => { state.notify = i.checked; persist(); };
  c.append(i, "Avisar quando terminar ou precisar de mim (com a janela fora de foco)");
  return [txt("div", "sec2", "NOTIFICAÇÕES"), c];
}

async function settingsView(s) {
  const d = await query(s.id, "usage", "force", 12000);
  if (!d || !d.plan) return [txt("div", "pmsg", "Sem resposta do backend (atualize o app e a CLI para a mesma versão).")];
  const out = [txt("div", "sec2", `CONSUMO DO PLANO${d.plan.ok && d.plan.data.plan ? " · " + d.plan.data.plan.toUpperCase() : ""}`)];
  if (!d.plan.ok) out.push(txt("div", "pmsg", d.plan.reason));
  else {
    for (const b of d.plan.data.buckets) out.push(meterCard(b.label, b.percent, b.resetsAt ? `reseta em ${resetIn(b.resetsAt)}` : ""));
    const x = d.plan.data.extra;
    if (x) out.push(meterCard("Uso extra (mês)", x.percent, `${x.used.toFixed(2)} de ${x.limit.toFixed(2)} ${x.currency}`));
    if (!d.plan.data.buckets.length && !x) out.push(txt("div", "pmsg", "A Anthropic não devolveu limites para esta conta."));
  }
  const u = d.session?.usage ?? {};
  out.push(txt("div", "sec2", "ESTA SESSÃO"));
  const c = el("div", "card2");
  c.append(txt("div", "", `↑${fmtTok(u.input)}  ↓${fmtTok(u.output)}  · cache ${fmtTok(u.cacheRead)}${d.session?.costUsd ? `  · US$ ${d.session.costUsd.toFixed(2)}` : ""}`),
    txt("div", "sub2", `${d.model ?? ""} · contexto ${fmtTok(d.session?.contextTokens)}${d.session?.contextWindow ? " / " + fmtTok(d.session.contextWindow) : ""}`));
  out.push(c);
  out.push(txt("div", "sec2", "MODELO NATIVO (NA SUA MÁQUINA, SEM TOKENS)"));
  const l = d.slm, lc = el("div", "card2");
  if (l) lc.append(txt("div", "", `${l.calls} chamadas  · ↑${fmtTok(l.tokensIn)}  ↓${fmtTok(l.tokensOut)} (estimado)`),
    txt("div", "sub2", `${(l.ms / 1000).toFixed(1)}s de processamento${l.tokensSaved ? ` · ~${fmtTok(l.tokensSaved)} tokens poupados do Claude na compactação` : ""}`));
  else lc.append(txt("div", "sub2", "Não usado nesta sessão."));
  out.push(lc, ...hybridView(s, d), ...endpointView(s), btn("Atualizar", refreshPanel));
  return out;
}

async function agentsView(s) {
  const list = await query(s.id, "agents", "");
  return (list ?? []).map((a) => {
    const c = el("div", "card2"); const h = el("div", "h");
    h.append(txt("b", "", a.name), txt("span", "tag", a.source === "builtin" ? "embutido" : "projeto"));
    if (a.model) h.append(txt("span", "tag", a.model));
    c.append(h, txt("div", "sub2", a.description), txt("div", "sub2", "ferramentas: " + a.tools));
    return c;
  });
}

async function graphView(s, q) {
  const d = await query(s.id, "symbols", q, 20000);
  if (!d) return [txt("div", "pmsg", "Grafo indisponível (outro processo está indexando?).")];
  const out = [];
  const top = el("div", "card2"); const h = el("div", "h");
  h.append(txt("span", "", `${d.stats.symbols} símbolos · ${d.stats.files} arquivos · ${d.stats.notes} notas`),
    btn("Reindexar", async (e) => { e.target.disabled = true; e.target.textContent = "Indexando…"; const r = await action(s.id, "graph.reindex"); note(s, r.ok ? "info" : "error", r.msg); renderMessages(); refreshPanel(); }));
  top.append(h); out.push(top);
  if (!d.rows.length) out.push(txt("div", "pmsg", q ? "Nenhum símbolo com esse nome." : "Grafo vazio: use Reindexar."));
  for (const r of d.rows) {
    const c = el("div", "card2 sym"); const hh = el("div", "h");
    hh.append(txt("b", "", r.name), txt("span", "tag", r.kind), txt("span", "sub2", `${r.file}:${r.line}`));
    const more = el("div");
    c.onclick = async () => {
      if (more.firstChild) return more.replaceChildren();
      const x = await query(s.id, "symbol", r.id, 20000);
      const list = (title, arr) => { more.append(txt("div", "sec2", `${title} (${arr.length})`)); for (const y of arr) more.append(txt("div", "sub2", `${y.name} · ${y.file}:${y.line}`)); };
      if (x?.callers) { list("QUEM CHAMA", x.callers); list("O QUE CHAMA", x.callees); }
    };
    c.append(hh, more); out.push(c);
  }
  return out;
}

async function memoryView(s, q) {
  const notes = await query(s.id, "notes", q, 20000);
  if (!notes?.length) return [txt("div", "pmsg", q ? "Nenhuma nota encontrada." : "Sem notas ainda. O agente grava decisões e bugs aqui com remember.")];
  return notes.map((n) => {
    const c = el("div", "card2"); const h = el("div", "h");
    h.append(txt("span", "tag", n.kind), txt("span", "sub2", new Date(n.ts).toLocaleDateString()),
      btn("Apagar", async () => { if (!confirm("Apagar esta nota da memória?")) return; const r = await action(s.id, "note.delete", n.id); if (!r.ok) note(s, "error", r.msg); refreshPanel(); }));
    c.append(h, txt("div", "", n.text));
    if (n.refs?.length) c.append(txt("div", "sub2", n.refs.join(" · ")));
    return c;
  });
}

document.querySelectorAll("#panel-btns button").forEach((b) => (b.onclick = () => (panelId === b.dataset.panel ? closePanel() : openPanel(b.dataset.panel))));
$("settings-btn").onclick = () => (panelId === "settings" ? closePanel() : openPanel("settings"));
$("update-badge").onclick = () => openPanel("settings");
$("panel-x").onclick = closePanel;
// verificação automática ao abrir (o main limita a uma consulta por dia); falha de rede é silenciosa
setTimeout(() => checkUpdate(false).catch(() => {}), 4000);
$("panel-q").addEventListener("input", () => { clearTimeout(panelTimer); panelTimer = setTimeout(refreshPanel, 250); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panelId) closePanel(); });

// ---------- Modo Híbrido: medição e ajustes avançados ----------
const JUDGE_DEFAULT = { on: true, model: "haiku", threshold: 7, rounds: 2 };
const secs = (ms) => (ms / 1000).toFixed(1).replace(".", ",") + " s";

/** Mudança do Avançado: guarda na sessão (vai junto das demais configurações), avisa o backend e atualiza o rótulo do modo. */
function setHybrid(s, patch) {
  if (patch.judge) s.settings.judge = { ...JUDGE_DEFAULT, ...(s.settings.judge ?? {}), ...patch.judge };
  if (patch.profile) s.settings.profile = patch.profile;
  state.settings = { ...s.settings };
  if (runtime(s.id).backend === "on") api.write(s.id, { t: "config", ...patch });
  persist(); renderTop();
}

function hybridView(s, d) {
  const h = d.hybrid, set = s.settings, j = { ...JUDGE_DEFAULT, ...(set.judge ?? {}) };
  const out = [txt("div", "sec2", "MODO HÍBRIDO (SLM LOCAL + CLAUDE)")];
  const m = el("div", "card2");
  const answered = h ? h.local + h.escalated + h.claudeRouted : 0;
  if (!h || !answered) m.append(txt("div", "sub2", set.work === "hybrid" ? "Nenhum pedido passou pelo roteador nesta sessão ainda." : "Desligado. Ative “Híbrido” no seletor do campo de mensagem para o SLM local atender o que for simples."));
  else {
    const avg = (ms, n) => (n ? secs(ms / n) : "—");
    m.append(
      txt("div", "", `${h.local} respondida${h.local === 1 ? "" : "s"} no modelo local · ${h.escalated} escalada${h.escalated === 1 ? "" : "s"} ao Claude depois de tentar · ${h.claudeRouted} direto ao Claude`),
      txt("div", "sub2", `Tokens do Claude evitados: ~${fmtTok(h.avoidedTokens)} (estimativa: só o pedido e a resposta, sem o contexto da conversa)`),
      txt("div", "sub2", `Juiz: ${h.judgeCalls} chamada${h.judgeCalls === 1 ? "" : "s"}, ${h.rounds} rodada${h.rounds === 1 ? "" : "s"} de refinamento, ~${fmtTok(h.judgeTokensIn)} entrada / ~${fmtTok(h.judgeTokensOut)} saída no ${j.model}`),
      txt("div", "sub2", `Latência: resposta local ${avg(h.localMs, h.local)} em média (inclui o juiz) · roteador ${avg(h.routerMs, h.routerCalls)} · turno no Claude ${avg(h.claudeMs, h.claudeTurns)} (${h.claudeTurns} turno${h.claudeTurns === 1 ? "" : "s"})`),
    );
  }
  out.push(m);

  const adv = el("div", "card2 adv");
  adv.append(txt("div", "", "Avançado"));
  const row = (label, node, hint) => { const r = el("div", "qt-row"); r.append(txt("span", "sub2", label), node); if (hint) r.title = hint; adv.append(r); return node; };
  const select = (opts, value, onch) => { const x = el("select"); for (const [v, l] of opts) { const o = el("option"); o.value = v; o.textContent = l; x.append(o); } x.value = value; x.onchange = () => onch(x.value); return x; };
  const num = (value, lo, hi, onch) => { const x = el("input"); x.type = "number"; x.min = lo; x.max = hi; x.value = value; x.style.width = "64px"; x.onchange = () => { const v = Math.min(hi, Math.max(lo, Math.round(+x.value || lo))); x.value = v; onch(v); }; return x; };
  row("Tipo do projeto", select([["auto", `Automático (detectado: ${h?.profileNow === "text" ? "texto" : "código"})`], ["code", "Código (tasks e testes)"], ["text", "Texto (seções e citações conferidas)"]], set.profile ?? "auto", (v) => setHybrid(s, { profile: v })),
    "Texto: o redator local escreve seções e as citações são conferidas por código contra as fontes do projeto.");
  const chk = el("input"); chk.type = "checkbox"; chk.checked = j.on; chk.onchange = () => setHybrid(s, { judge: { on: chk.checked } });
  row("Juiz valida respostas locais", chk, "Sem o juiz, nenhuma resposta local é entregue: tudo vai ao Claude.");
  row("Modelo do juiz", select([["haiku", "Haiku (barato)"], ["sonnet", "Sonnet"], ["opus", "Opus"]], j.model, (v) => setHybrid(s, { judge: { model: v } })));
  row("Nota mínima (1–10)", num(j.threshold, 1, 10, (v) => setHybrid(s, { judge: { threshold: v } })), "Abaixo disso, o Qwen reescreve com o feedback do juiz.");
  row("Rodadas de refinamento (0–4)", num(j.rounds, 0, 4, (v) => setHybrid(s, { judge: { rounds: v } })), "Esgotadas as rodadas, o pedido vai ao Claude com o melhor rascunho e a crítica.");
  out.push(adv);
  return out;
}
