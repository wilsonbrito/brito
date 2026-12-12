// Painel "Alterações": o que mudou nos arquivos desde o último commit (dados de desktop/changes.mjs).

/** Texto do `git diff` → [{ path, add, del, lines, binary }]. Cabeçalhos só valem antes do primeiro @@. */
function parseDiff(text) {
  return text.split(/^diff --git /m).slice(1).map((chunk) => {
    const lines = chunk.replace(/\n$/, "").split("\n");
    const at = lines.findIndex((l) => l.startsWith("@@"));
    const head = at < 0 ? lines : lines.slice(0, at);
    const body = at < 0 ? [] : lines.slice(at);
    const pick = (re) => head.map((l) => l.match(re)?.[1]).find(Boolean)?.replace(/\t$/, "").replace(/^"|"$/g, "");
    const path = pick(/^\+\+\+ "?b\/(.*)/) ?? pick(/^--- "?a\/(.*)/) ?? pick(/^rename to (.*)/) ?? head[0].match(/ "?b\/(.*?)"?$/)?.[1] ?? head[0];
    return { path, lines: body, add: body.filter((l) => l[0] === "+").length, del: body.filter((l) => l[0] === "-").length, binary: head.some((l) => l.startsWith("Binary files")) };
  });
}

/** Arquivo ainda fora do git: todas as linhas entram como novas. */
function newFileDiff({ path, text }) {
  const lines = text ? text.replace(/\n$/, "").split("\n").map((l) => `+${l}`) : [];
  return { path, lines, add: lines.length, del: 0, binary: text === null };
}

const MAX_DIFF_LINES = 1500;
function changeLines(f) {
  const box = el("div", "diff full");
  if (!f.lines.length) { box.append(txt("div", "pmsg", f.binary ? "Arquivo binário ou grande demais." : "Sem mudança de texto.")); return box; }
  for (const l of f.lines.slice(0, MAX_DIFF_LINES)) box.append(txt("div", "dl" + (l.startsWith("@@") ? " hunk" : l[0] === "+" ? " add" : l[0] === "-" ? " del" : ""), l));
  if (f.lines.length > MAX_DIFF_LINES) box.append(txt("div", "pmsg", `… mais ${f.lines.length - MAX_DIFF_LINES} linhas`));
  return box;
}

const toggledChanges = new Map(); // arquivos que o usuário abriu ou fechou à mão: a atualização automática respeita
async function changesView(s) {
  const root = projectOf(s)?.path;
  const r = await api.gitChanges(root);
  if (!r.ok || r.data.error) return [txt("div", "pmsg", r.error ?? r.data.error)];
  const { diff, untracked, more } = r.data;
  const files = [...parseDiff(diff), ...untracked.map(newFileDiff)];
  if (!files.length) return [txt("div", "pmsg", "Nenhuma alteração desde o último commit.")];
  const sum = (k) => files.reduce((n, f) => n + f[k], 0);
  const total = files.length + more;
  const head = el("div", "pmsg");
  head.append(txt("span", "plus", `+${sum("add")} `), txt("span", "minus", `−${sum("del")} `), `em ${total} arquivo${total === 1 ? "" : "s"}, desde o último commit`);
  const small = sum("add") + sum("del") < 400;
  return [head, ...files.map((f) => {
    const e = el("details", "card2 change");
    const sm = el("summary", "h");
    sm.append(txt("b", "", f.path), txt("span", "plus", `+${f.add}`), txt("span", "minus", `−${f.del}`));
    e.append(sm);
    const key = `${root}\n${f.path}`;
    const fill = () => { if (e.open && e.children.length === 1) e.append(changeLines(f)); };
    e.open = toggledChanges.get(key) ?? small;
    fill();
    sm.onclick = () => toggledChanges.set(key, !e.open);
    e.ontoggle = fill;
    return e;
  }), ...(more > 0 ? [txt("div", "pmsg", `… e mais ${more} arquivos novos`)] : [])];
}

let changesTimer;
/** O agente mexeu em algo: redesenha o painel, se estiver aberto, sem perder a rolagem. */
function changesSoon() {
  if (panelId !== "changes") return;
  clearTimeout(changesTimer);
  changesTimer = setTimeout(async () => {
    if (panelId !== "changes") return;
    const top = $("panel-body").scrollTop;
    await refreshPanel();
    $("panel-body").scrollTop = top;
  }, 600);
}
