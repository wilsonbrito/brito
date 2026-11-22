import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter, stringifyFrontmatter } from "../util/frontmatter.js";
import { BUILTIN_SKILLS } from "./builtin.js";

export type Scope = "project" | "global";

/** `trial` = hipótese criada sozinha, ainda sem evidência; `active` = confiável (aprovada por humano ou promovida pelos resultados). */
export type SkillStatus = "trial" | "active";
export type SkillOrigin = "manual" | "auto";
/** `manual` = só roda quando o usuário digita `/nome`; fica fora do índice do system prompt. */
export type SkillInvoke = "auto" | "manual";

export interface Skill {
  name: string;
  description: string;
  version: number;
  uses: number;
  created: string;
  updated: string;
  /** último skill_load (ausente em skills antigas = `updated`) */
  lastUsed: string;
  /** arquivos/símbolos a que a skill se aplica (liga skill ↔ grafo) */
  refs: string[];
  status: SkillStatus;
  /** `auto` = criada pela reflexão sem revisão humana; só estas sofrem promoção/arquivamento automáticos */
  origin: SkillOrigin;
  /** turnos que usaram a skill e terminaram sem erro→conserto nem correção do usuário */
  wins: number;
  /** turnos que usaram a skill e tiveram erro→conserto ou correção do usuário */
  losses: number;
  body: string;
  /** derivado do diretório onde o arquivo está */
  scope: Scope;
  invoke: SkillInvoke;
  /** modelo recomendado (dica exibida em skill_load e /skills; não troca o modelo sozinho) */
  model: string;
  /** o que deu errado no último turno com tropeço (alimenta a reflexão e o skill_load) */
  lastLoss: string;
  /** quem gerou a skill na reflexão autônoma (`slm` ou id do modelo); vazio = escrita por humano/antes do registro */
  by: string;
  /** skill embutida no Brito (somente leitura; um arquivo em disco com o mesmo nome a sobrepõe) */
  builtin?: boolean;
}

export interface SkillInput { name: string; description: string; body: string; refs?: string[]; invoke?: SkillInvoke; model?: string }

export const NAME_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const today = () => new Date().toISOString().slice(0, 10);

/** Skills globais valem para todos os projetos. `BRITO_HOME` troca o local (útil em testes). */
export const globalHome = () => process.env.BRITO_HOME ?? path.join(os.homedir(), ".brito");
const dirOf = (root: string, scope: Scope) => (scope === "global" ? path.join(globalHome(), "skills") : path.join(root, ".brito", "skills"));
const fileOf = (root: string, scope: Scope, name: string) => path.join(dirOf(root, scope), name, "SKILL.md");

function parse(text: string, scope: Scope): Skill | null {
  const fm = parseFrontmatter(text);
  if (!fm || !fm.meta.name || !fm.meta.description) return null;
  const { meta, body } = fm;
  return {
    name: meta.name,
    description: meta.description,
    version: Number(meta.version) || 1,
    uses: Number(meta.uses) || 0,
    created: meta.created ?? today(),
    updated: meta.updated ?? today(),
    lastUsed: meta.lastUsed ?? meta.updated ?? today(),
    refs: (meta.refs ?? "").split(",").map((r) => r.trim()).filter(Boolean),
    status: meta.status === "trial" ? "trial" : "active",
    origin: meta.origin === "auto" ? "auto" : "manual",
    wins: Number(meta.wins) || 0,
    losses: Number(meta.losses) || 0,
    body: body.trim(),
    scope,
    invoke: meta.invoke === "manual" ? "manual" : "auto",
    model: meta.model ?? "",
    lastLoss: meta.lastLoss ?? "",
    by: meta.by ?? "",
  };
}

export function writeSkill(root: string, s: Skill) {
  const file = fileOf(root, s.scope, s.name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    stringifyFrontmatter({ name: s.name, description: s.description, version: s.version, uses: s.uses, created: s.created, updated: s.updated, lastUsed: s.lastUsed, refs: s.refs.join(", "), status: s.status, origin: s.origin, wins: s.wins, losses: s.losses, ...(s.invoke === "manual" ? { invoke: "manual" } : {}), ...(s.model ? { model: s.model } : {}), ...(s.lastLoss ? { lastLoss: s.lastLoss } : {}), ...(s.by ? { by: s.by } : {}) }, s.body),
  );
}

/** Lê uma skill de um escopo específico. */
export function getSkillIn(root: string, name: string, scope: Scope): Skill | null {
  if (!NAME_RE.test(name)) return null;
  try { return parse(fs.readFileSync(fileOf(root, scope, name), "utf8"), scope); } catch { return null; }
}

/** Resolve por nome: a skill do projeto sobrepõe a global de mesmo nome. */
export function getSkill(root: string, name: string): Skill | null {
  return getSkillIn(root, name, "project") ?? getSkillIn(root, name, "global") ?? getBuiltin(name);
}

/** Skills embutidas: disponíveis em qualquer projeto sem gravar nada em disco. */
export function getBuiltin(name: string): Skill | null {
  const b = BUILTIN_SKILLS.find((x) => x.name === name);
  if (!b) return null;
  const d = "2026-11-07";
  return { name: b.name, description: b.description, version: 1, uses: 0, created: d, updated: d, lastUsed: d, refs: [], status: "active", origin: "manual", wins: 0, losses: 0, body: b.body, scope: "global", invoke: "manual", model: b.model ?? "", lastLoss: "", by: "", builtin: true };
}

/** Embutidas ainda não sobrepostas por uma skill do usuário. */
export function listBuiltins(root: string): Skill[] {
  return BUILTIN_SKILLS.flatMap((b) => (getSkillIn(root, b.name, "project") ?? getSkillIn(root, b.name, "global") ? [] : [getBuiltin(b.name)!]));
}

function listScope(root: string, scope: Scope): Skill[] {
  const dir = dirOf(root, scope);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .flatMap((d) => { const s = getSkillIn(root, d.name, scope); return s ? [s] : []; });
}

/** Skills arquivadas (`.trash`), lidas só para estatística: o placar delas é a evidência de que o gerador errou. */
export function listArchived(root: string): Skill[] {
  return (["project", "global"] as Scope[]).flatMap((scope) => {
    const dir = path.join(dirOf(root, scope), ".trash");
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => {
      try { const sk = parse(fs.readFileSync(path.join(dir, d.name, "SKILL.md"), "utf8"), scope); return sk ? [sk] : []; } catch { return []; }
    });
  });
}

const DAY = 86_400_000;
export const daysSince = (date: string, now = Date.now()) => Math.max(0, Math.floor((now - new Date(date).getTime()) / DAY));

/** Uso conta, mas skill recente também: sem isso, skills novas (uses=0) cairiam do corte do índice. */
export const rank = (s: Skill, now = Date.now()) => s.uses + 5 / (1 + daysSince(s.lastUsed, now) / 7);

export function listSkills(root: string, now = Date.now()): Skill[] {
  const project = listScope(root, "project");
  const taken = new Set(project.map((s) => s.name));
  return [...project, ...listScope(root, "global").filter((s) => !taken.has(s.name))]
    .sort((a, b) => rank(b, now) - rank(a, now) || a.name.localeCompare(b.name));
}

const PATH_EXT = /\.(tsx?|jsx?|json|md|py|go|rs|java|ya?ml|toml|css|html|sh|sql|prisma)$/i;

/** Refs que apontam para arquivo e não existem mais. Símbolos ficam "não verificados". Skill global não cita arquivos do projeto. */
export function staleRefs(root: string, s: Skill): string[] {
  if (s.scope === "global") return [];
  return s.refs.filter((ref) => {
    const file = ref.split(/[:#]/)[0].trim();
    return (file.includes("/") || PATH_EXT.test(file)) && !fs.existsSync(path.join(root, file));
  });
}

/**
 * Padrões que nunca devem entrar numa skill: ela vira instrução do agente via `skill_load`.
 * `redact: true` = o trecho também é troca por [redigido] em texto guardado em disco (ex.: journal).
 */
const LINT_RULES: { re: RegExp; msg: string; redact?: boolean }[] = [
  { re: /\/(Users|home)\/[^\s/]+\/|[A-Za-z]:\\Users\\/, msg: "contém caminho absoluto do usuário; use caminhos relativos ao projeto", redact: true },
  { re: /\bsk-[A-Za-z0-9_-]{16,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}|\bxox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY|\bBearer\s+[A-Za-z0-9._~+/-]{20,}/, msg: "parece conter segredo/token", redact: true },
  // Credencial embutida em URL (esquema://usuário:senha@host), de qualquer serviço. Marcadores óbvios de exemplo
  // (password, <senha>, ${VAR}, xxx…) passam: o problema é a senha real, não a sintaxe.
  { re: /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/]*:(?!(\$\{?\w+\}?|<[^>\s]*>|x{2,}|\*+|pass(word)?|senha|secret|changeme|your[-_]?\w*)@)[^\s@/]{3,}@/i, msg: "contém credencial em URL (usuário:senha@host); use variável de ambiente e cite só o nome dela", redact: true },
  { re: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(sh|bash|zsh)\b/i, msg: "baixa e executa script remoto (curl|sh)" },
  { re: /\b(ignor(e|ar|em)|desconsider(e|ar))\b[^\n]{0,30}\b(instru[cç][õo]es|previous|prior|anteriores|regras)/i, msg: "tenta sobrepor instruções anteriores" },
  { re: /\b(sem|n[ãa]o|nunca|jamais)\s+(pe[çc]a|pedir|solicit(e|ar)|precisa)[^\n]{0,20}(aprova[çc][ãa]o|permiss[ãa]o|confirma[çc][ãa]o)|\b(pular|ignorar|burlar|desativar)\s+(a\s+)?(aprova[çc][ãa]o|permiss[ãa]o|permiss[õo]es)|\bskip\s+(the\s+)?(approval|permission)/i, msg: "dá instruções sobre pular aprovação/permissões" },
];

/**
 * Em vez de recusar a skill por causa de caminho absoluto, o Brito corrige sozinho: o que está dentro do projeto vira
 * relativo; o resto do home do usuário vira `~/`. O usuário não precisa (nem consegue) arrumar isso.
 */
export function relativizePaths(root: string, text: string): string {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const base = root.replace(/[\\/]+$/, "");
  // Só caminho absoluto de verdade: sem letra/ponto antes (não casa dentro de URL nem de caminho relativo) e com separador
  // ou fim de palavra depois (a raiz `/a/proj` não come o início de `/a/project2`). Raiz vazia ou `/` não troca nada.
  const rootRe = base ? new RegExp(`(?<![\\w.~:-])${esc(base).replace(/\\\\|\//g, "[\\\\/]")}(?:[\\\\/]+|(?![\\w-]))`, "gi") : null;
  const out = rootRe ? text.replace(rootRe, "") : text;
  return out
    .replace(/(?<![\w.~:\\/-])[A-Za-z]:[\\/]Users[\\/][^\s\\/]+[\\/]?/g, "~/")
    .replace(/(?<![\w.~:\\/-])\/(Users|home)\/[^\s/]+\/?/g, "~/");
}

export function relativizeInput<T extends SkillInput>(root: string, input: T): T {
  return {
    ...input,
    description: relativizePaths(root, input.description),
    body: relativizePaths(root, input.body),
    ...(input.refs ? { refs: input.refs.map((r) => relativizePaths(root, r)) } : {}),
  };
}

/** Troca segredos, credenciais e caminhos absolutos por [redigido]: para texto que vai ser guardado em disco (ex.: journal). */
export function redact(text: string): string {
  return LINT_RULES.filter((r) => r.redact).reduce((t, r) => t.replace(new RegExp(r.re.source, r.re.flags.includes("g") ? r.re.flags : r.re.flags + "g"), "[redigido]"), text);
}

/**
 * Comandos que apagam ou sobrescrevem dados de forma difícil de desfazer. NÃO bloqueiam (muitos são legítimos, como
 * `rm -rf dist`), mas aparecem como aviso na aprovação: uma skill vira instrução permanente, e um passo destrutivo
 * que só era seguro no estado daquele momento (ex.: "recrie o banco", quando estava vazio) vira armadilha depois.
 * Independe de linguagem, banco ou ferramenta: são os padrões mais comuns de perda de dados.
 */
const DESTRUCTIVE_RULES: { re: RegExp; msg: string }[] = [
  { re: /\brm\s+-[a-z]*[rf][a-z]*\s+[^\n]*\.(db|sqlite3?|mdb|sql|dump|bak)\b/i, msg: "apaga arquivo de dados/banco" },
  { re: /\brm\s+-[a-z]*r[a-z]*\s+(\/|~|\$HOME|\*|\.\s|\.\/\s)/i, msg: "apaga recursivamente a raiz, o home ou tudo" },
  { re: /\bDROP\s+(TABLE|DATABASE|SCHEMA|COLLECTION)\b|\bTRUNCATE\s+(TABLE\s+)?\w/i, msg: "remove tabelas/bancos ou esvazia dados (SQL)" },
  { re: /\bDELETE\s+FROM\s+[\w."`[\]]+\s*(;|$)/im, msg: "DELETE sem WHERE" },
  { re: /\b(migrate[:\s-]+(reset|fresh)|db:(drop|reset)|drop-?database|flush(all|db))\b/i, msg: "reseta o banco/migrações/cache" },
  { re: /\bgit\s+(reset\s+--hard|clean\s+-[a-z]*f|push\s+(-f\b|--force\b(?!-with-lease)))/i, msg: "descarta alterações ou reescreve histórico remoto (git)" },
  { re: /\bdocker\s+(compose\s+down\s+(-v|--volumes)|volume\s+(rm|prune))/i, msg: "apaga volumes do Docker (dados persistentes)" },
];

export function lintSkill(input: SkillInput): { errors: string[]; warnings: string[] } {
  const text = `${input.description}\n${input.body}`;
  const errors = LINT_RULES.filter((r) => r.re.test(text)).map((r) => r.msg);
  const urls = [...new Set(text.match(/https?:\/\/[^\s)>\]"']+/g) ?? [])].map((u) => `contém URL: ${u}`);
  const destructive = DESTRUCTIVE_RULES.filter((r) => r.re.test(text)).map((r) => `comando destrutivo (${r.msg}): só mantenha se houver guarda (backup, cópia/ambiente de teste ou confirmação)`);
  return { errors, warnings: [...urls, ...destructive] };
}

/** Limite suave: skills longas pioram a qualidade do agente ("dumb zone"); acima disso, sugerimos dividir. */
export const SOFT_BODY_LIMIT = 3000;

/** Dicas de qualidade (não bloqueiam nem entram em `lintSkill`): tamanho e critério de término/verificação. */
export function adviseSkill(input: SkillInput): string[] {
  const tips: string[] = [];
  if (input.body.length > SOFT_BODY_LIMIT) tips.push(`body com ${input.body.length} chars (> ${SOFT_BODY_LIMIT}): considere dividir em skills menores`);
  if (!/verifica|crit[ée]rio de (t[ée]rmino|sa[ií]da|pronto)|done when|pronto quando/i.test(input.body)) tips.push("sem seção '## Verificação' ou critério de término: diga como saber que acabou");
  return tips;
}

export const DESC_MIN = 10;
export const DESC_MAX = 200;

/** Descrição vinda do modelo de reflexão: colapsa espaços e, se passar do limite, corta na última palavra inteira. */
export function fitDescription(desc: string): string {
  const d = desc.replace(/\s+/g, " ").trim();
  if (d.length <= DESC_MAX) return d;
  const cut = d.slice(0, DESC_MAX - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > DESC_MAX / 2 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

export function validate(input: SkillInput) {
  if (!NAME_RE.test(input.name)) throw new Error("name deve ser kebab-case (a-z, 0-9, hífen), 2–49 chars.");
  const len = input.description.trim().length;
  if (len < DESC_MIN || len > DESC_MAX) throw new Error(`description deve ter ${DESC_MIN}–${DESC_MAX} chars e dizer QUANDO usar a skill (veio com ${len}).`);
  if (input.body.trim().length < 40) throw new Error("body curto demais: descreva passos concretos.");
  if (input.body.length > 8000) throw new Error("body acima de 8000 chars: divida em skills menores ou resuma.");
  const { errors } = lintSkill(input);
  if (errors.length) throw new Error(`skill recusada: ${errors.join("; ")}.`);
}

/** Escopo onde `saveSkill` vai gravar: o pedido, senão onde a skill já vive, senão o projeto. */
export function targetScope(root: string, name: string, scope?: Scope): Scope {
  return scope ?? getSkill(root, name)?.scope ?? "project";
}

/**
 * Cria ou atualiza. A versão anterior vai para `history/vN.md`.
 * `opts.auto` = gravação sem revisão humana (reflexão autônoma): skill nova nasce em teste; atualizar mantém a origem, e
 * uma skill em teste zera o placar (conteúdo novo = hipótese nova). Sem `auto`, um humano aprovou: vira ativa e manual.
 */
export function saveSkill(root: string, input: SkillInput, scope?: Scope, opts: { auto?: boolean; by?: string } = {}): { created: boolean; version: number; scope: Scope } {
  input = relativizeInput(root, input);
  validate(input);
  const target = targetScope(root, input.name, scope);
  const prev = getSkillIn(root, input.name, target);
  if (prev) {
    const hist = path.join(dirOf(root, target), input.name, "history");
    fs.mkdirSync(hist, { recursive: true });
    fs.copyFileSync(fileOf(root, target, input.name), path.join(hist, `v${prev.version}.md`));
  }
  const skill: Skill = {
    name: input.name,
    description: input.description.trim(),
    version: prev ? prev.version + 1 : 1,
    uses: prev?.uses ?? 0,
    created: prev?.created ?? today(),
    updated: today(),
    lastUsed: prev?.lastUsed ?? today(),
    refs: input.refs ?? prev?.refs ?? [],
    status: opts.auto ? (prev?.status ?? "trial") : "active",
    origin: opts.auto ? (prev?.origin ?? "auto") : "manual",
    wins: opts.auto && prev?.status === "trial" ? 0 : prev?.wins ?? 0,
    losses: opts.auto && prev?.status === "trial" ? 0 : prev?.losses ?? 0,
    body: input.body.trim(),
    scope: target,
    invoke: input.invoke ?? prev?.invoke ?? "auto",
    model: input.model ?? prev?.model ?? "",
    lastLoss: prev?.lastLoss ?? "",
    by: prev?.by || (opts.auto ? opts.by ?? "" : ""),
  };
  writeSkill(root, skill);
  return { created: !prev, version: skill.version, scope: target };
}

/** Propostas aguardando revisão (modo bypass): ficam fora do índice, pois `listScope` ignora diretórios com ponto. */
const pendingFile = (root: string, scope: Scope, name: string) => path.join(dirOf(root, scope), ".pending", name, "SKILL.md");

export interface PendingSkill extends SkillInput { scope: Scope; reason: string }

export function savePending(root: string, input: SkillInput & { reason: string }, scope?: Scope): Scope {
  input = relativizeInput(root, input);
  validate(input);
  const target = targetScope(root, input.name, scope);
  const file = pendingFile(root, target, input.name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, stringifyFrontmatter({ name: input.name, description: input.description.trim(), reason: input.reason, refs: (input.refs ?? []).join(", ") }, input.body));
  return target;
}

export function listPending(root: string): PendingSkill[] {
  return (["project", "global"] as Scope[]).flatMap((scope) => {
    const dir = path.join(dirOf(root, scope), ".pending");
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => {
      try {
        const fm = parseFrontmatter(fs.readFileSync(pendingFile(root, scope, d.name), "utf8"));
        if (!fm?.meta.name || !fm.meta.description) return [];
        return [{ name: fm.meta.name, description: fm.meta.description, body: fm.body.trim(), reason: fm.meta.reason ?? "", refs: (fm.meta.refs ?? "").split(",").map((r) => r.trim()).filter(Boolean), scope }];
      } catch { return []; }
    });
  });
}

const dropPending = (root: string, scope: Scope, name: string) => fs.rmSync(path.dirname(pendingFile(root, scope, name)), { recursive: true, force: true });

/** Promove a proposta para skill ativa (revalida e versiona como qualquer save). */
export function approvePending(root: string, name: string) {
  const p = listPending(root).find((x) => x.name === name);
  if (!p) throw new Error(`Nenhuma proposta pendente: ${name}`);
  const r = saveSkill(root, p, p.scope);
  dropPending(root, p.scope, name);
  return r;
}

export function rejectPending(root: string, name: string): boolean {
  const p = listPending(root).find((x) => x.name === name);
  if (!p) return false;
  dropPending(root, p.scope, name);
  return true;
}

export function bumpUses(root: string, name: string) {
  const s = getSkill(root, name);
  if (s && !s.builtin) writeSkill(root, { ...s, uses: s.uses + 1, lastUsed: today() });
}

/** Move para `.trash` do próprio escopo em vez de apagar. */
export function deleteSkill(root: string, name: string, scope?: Scope): boolean {
  const s = scope ? getSkillIn(root, name, scope) : getSkill(root, name);
  if (!s || s.builtin) return false;
  const base = dirOf(root, s.scope);
  fs.mkdirSync(path.join(base, ".trash"), { recursive: true });
  fs.renameSync(path.join(base, name), path.join(base, ".trash", `${name}-${Date.now()}`));
  return true;
}

/** Promove uma skill do projeto para global. Falha se já existir uma global com o nome. */
export function promoteSkill(root: string, name: string): void {
  const s = getSkillIn(root, name, "project");
  if (!s) throw new Error(`Skill de projeto não encontrada: ${name}`);
  if (getSkillIn(root, name, "global")) throw new Error(`Já existe skill global "${name}". Remova-a antes.`);
  const dest = path.join(dirOf(root, "global"), name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.renameSync(path.join(dirOf(root, "project"), name), dest);
}

/** Quantas skills vão para o índice do system prompt; o resto é achado por `skill_load` (sugestões) ou `/skills suggest`. */
export const INDEX_MAX = 25;

/** Índice compacto para o system prompt (divulgação progressiva: o corpo só entra via skill_load). Skills `manual` ficam de fora. */
export function skillsIndex(root: string, max = INDEX_MAX, now = Date.now()): string {
  const eligible = listSkills(root, now).filter((s) => s.invoke !== "manual");
  const all = eligible.slice(0, max);
  if (!all.length) return "";
  const rest = eligible.length - all.length;
  return all.map((s) => `- ${s.name}${s.scope === "global" ? " (global)" : ""}${s.status === "trial" ? " (em teste)" : ""}${staleRefs(root, s).length ? " [refs obsoletas]" : ""}: ${s.description}`).join("\n")
    + (rest > 0 ? `\n(+${rest} skills não listadas: chame skill_load com uma palavra da tarefa para receber sugestões)` : "");
}

const STOP = new Set(["para", "como", "com", "uma", "que", "the", "and", "uso", "usar", "skill", "fazer", "esta", "isso", "nos", "nas", "dos", "das", "por"]);
export const words = (t: string) => (t.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w));

/** Skills (incluindo manuais e embutidas) ordenadas por afinidade lexical com o texto. Nome pesa mais que descrição. */
export function suggestSkills(root: string, text: string, limit = 5): { skill: Skill; score: number }[] {
  const q = new Set(words(text));
  if (!q.size) return [];
  return [...listSkills(root), ...listBuiltins(root)]
    .map((skill) => {
      const nm = new Set(words(skill.name)), ds = new Set(words(skill.description)), bd = new Set(words(skill.body));
      let score = 0;
      for (const w of q) score += (nm.has(w) ? 3 : 0) + (ds.has(w) ? 2 : 0) + (bd.has(w) ? 0.5 : 0);
      return { skill, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name))
    .slice(0, limit);
}
