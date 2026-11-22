import Parser from "web-tree-sitter";
import { glob as fg } from "tinyglobby";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { GraphStore } from "./store.js";
import { SFC_EXT, componentName, splitSfc, templateCalleeNames } from "./sfc.js";
import { Aliases, aliasCandidates } from "./aliases.js";
import { IDREF_PREFIX, IdIndex, MD_EXT, WIKI_PREFIX, WikiIndex, extractMarkdown } from "./markdown.js";
import { indexSections } from "./sections.js";
import { EXTRA_EXT, ProjectIndex, extractLang, isExtraLang, type Binding, type Call, type ExtraLang, type Sym } from "./langs.js";

const require = createRequire(import.meta.url);
const WASM_DIR = path.dirname(require.resolve("tree-sitter-wasms/package.json")) + "/out";

type Lang = "typescript" | "tsx" | "javascript" | "python" | "markdown" | ExtraLang;
const EXT: Record<string, Lang> = {
  ".ts": "typescript", ".mts": "typescript", ".cts": "typescript",
  ".tsx": "tsx", ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript", ".cjs": "javascript",
  ".py": "python",
  ".md": "markdown", ".markdown": "markdown",
  ...EXTRA_EXT,
};
/** Tudo que o grafo indexa: código em EXT e os scripts de componentes (.svelte/.vue/.astro). Usado também nas instruções do MCP. */
export const INDEXED_EXTENSIONS = [...Object.keys(EXT), ...SFC_EXT];


const parsers = new Map<Lang, Parser>();
async function getParser(lang: Lang): Promise<Parser> {
  let p = parsers.get(lang);
  if (p) return p;
  await Parser.init();
  p = new Parser();
  const wasm = lang === "javascript" ? "javascript" : lang;
  p.setLanguage(await Parser.Language.load(`${WASM_DIR}/tree-sitter-${wasm}.wasm`));
  parsers.set(lang, p);
  return p;
}

const FN_VALUES = new Set(["arrow_function", "function_expression", "function", "generator_function"]);

function extract(root: Parser.SyntaxNode, lang: Lang, file: string): { syms: Sym[]; calls: Call[]; imports: string[]; bindings: Binding[] } {
  const syms: Sym[] = [];
  const calls: Call[] = [];
  const imports: string[] = [];
  const bindings: Binding[] = [];
  const isPy = lang === "python";

  const mk = (name: string, kind: string, n: Parser.SyntaxNode): Sym => {
    const id = `${file}::${name}:${n.startPosition.row + 1}`;
    const dup = syms.find((x) => x.id === id); // getter+setter (ou overloads) na mesma linha: id único
    if (dup) { dup.endLine = Math.max(dup.endLine, n.endPosition.row + 1); return dup; }
    const s = { id, name, kind, file, startLine: n.startPosition.row + 1, endLine: n.endPosition.row + 1 };
    syms.push(s);
    return s;
  };

  const calleeOf = (fn: Parser.SyntaxNode | null): { name: string; obj: string } | null => {
    if (!fn) return null;
    if (fn.type === "identifier") return { name: fn.text, obj: "" };
    if (fn.type === "member_expression" || fn.type === "attribute") {
      const name = fn.childForFieldName(fn.type === "attribute" ? "attribute" : "property")?.text;
      const o = fn.childForFieldName("object");
      if (!name) return null;
      return { name, obj: o && (o.type === "identifier" || o.type === "this") ? o.text : "?" }; // "?" = membro de valor não nomeado
    }
    return null;
  };

  /**
   * O objeto literal é o valor de uma variável com nome e sem tipo declarado (`const api = { buscar() {} }`, também com
   * `as const`/`satisfies`)? Aí é um módulo, e os métodos continuam símbolos. Com tipo (`const b: ReplBackend = {…}`) é a
   * implementação de uma interface: quem chama usa o tipo, então o método não tem nome próprio no grafo.
   */
  const isNamedObject = (obj: Parser.SyntaxNode): boolean => {
    let p = obj.parent;
    while (p && (p.type === "as_expression" || p.type === "satisfies_expression" || p.type === "parenthesized_expression" || p.type === "non_null_expression")) p = p.parent;
    return p?.type === "variable_declarator" && p.childForFieldName("name")?.type === "identifier" && !p.childForFieldName("type");
  };

  /** `import("./x")` ou `require("./x")` com literal de texto → "./x". */
  const moduleSpecOf = (call: Parser.SyntaxNode): string | null => {
    const fn = call.childForFieldName("function");
    if (!fn || (fn.type !== "import" && !(fn.type === "identifier" && fn.text === "require"))) return null;
    const arg = call.childForFieldName("arguments")?.namedChildren[0];
    return arg?.type === "string" ? arg.text.slice(1, -1) : null;
  };
  /** Valor de uma declaração que carrega módulo: `await import("./x")` ou `require("./x")` (um `import()` sem await é Promise). */
  const loadedSpec = (val: Parser.SyntaxNode): string | null => {
    const v = val.type === "await_expression" ? val.namedChildren[0] : val;
    if (!v || v.type !== "call_expression") return null;
    if (val.type !== "await_expression" && v.childForFieldName("function")?.type === "import") return null;
    return moduleSpecOf(v);
  };

  const walk = (n: Parser.SyntaxNode, owner: Sym | null, cls: string | null) => {
    let nextOwner = owner;
    let nextCls = cls;
    switch (n.type) {
      case "function_declaration":
      case "generator_function_declaration":
      case "function_definition": {
        const name = n.childForFieldName("name")?.text;
        if (name) nextOwner = mk(cls ? `${cls}.${name}` : name, cls ? "method" : "function", n);
        break;
      }
      case "method_definition": {
        const name = n.childForFieldName("name")?.text;
        // Método de objeto literal anônimo (`defineTool({ run() {} })`, `return { ask() {} }`): quem o chama usa uma interface, e o nome
        // solto (`run`, `ask`) só atraía arestas falsas pela heurística por nome. Sem símbolo, o corpo conta para quem contém o objeto.
        if (name && n.parent?.type === "object" && !isNamedObject(n.parent)) break;
        if (name) nextOwner = mk(cls ? `${cls}.${name}` : name, "method", n);
        break;
      }
      case "class_declaration":
      case "class_definition": {
        const name = n.childForFieldName("name")?.text;
        if (name) { nextOwner = mk(name, "class", n); nextCls = name; }
        break;
      }
      case "variable_declarator": {
        const name = n.childForFieldName("name");
        const val = n.childForFieldName("value");
        if (name?.type === "identifier" && val && FN_VALUES.has(val.type)) nextOwner = mk(name.text, "function", n);
        // `const { a, b: c } = await import("./x")` / `const m = require("./x")`: os nomes viram bindings do módulo
        const spec = val && name && !isPy ? loadedSpec(val) : null;
        if (spec && name) {
          if (name.type === "identifier") bindings.push([name.text, spec, "*"]);
          else if (name.type === "object_pattern") {
            for (const p of name.namedChildren) {
              if (p.type === "shorthand_property_identifier_pattern") bindings.push([p.text, spec, p.text]);
              else if (p.type === "pair_pattern") {
                const key = p.childForFieldName("key")?.text, v = p.childForFieldName("value");
                if (key && v?.type === "identifier") bindings.push([v.text, spec, key]);
              }
            }
          }
        }
        break;
      }
      case "new_expression": { // `new Servico()`: instanciar é usar a classe (antes só call_expression contava)
        const c = calleeOf(n.childForFieldName("constructor"));
        if (c) calls.push({ callerId: owner?.id ?? null, callee: c.name, obj: c.obj, file });
        break;
      }
      case "export_statement": { // `export { a as b } from "./x"` e `export * from "./x"` (barrel): é import e reexport
        const src = n.childForFieldName("source")?.text.replace(/['"]/g, "");
        if (!src) { // `export default function f() {}` / `export default f`: guarda o nome real para `export { default as X } from` achar
          if (n.children.some((c) => c.type === "default")) {
            const d = n.childForFieldName("declaration"), v = n.childForFieldName("value");
            const nm = d?.childForFieldName("name")?.text ?? (v?.type === "identifier" ? v.text : null);
            if (nm) bindings.push([DEFAULT_EXPORT, "", nm]);
          }
          break;
        }
        imports.push(src);
        const clause = n.namedChildren.find((c) => c.type === "export_clause");
        if (clause) {
          for (const sp of clause.namedChildren) {
            const nm = sp.type === "export_specifier" ? sp.childForFieldName("name")?.text : null;
            if (nm) bindings.push([REEXPORT + (sp.childForFieldName("alias")?.text ?? nm), src, nm]);
          }
        } else if (!n.namedChildren.some((c) => c.type === "namespace_export")) bindings.push([`${REEXPORT}*:${src}`, src, "*"]);
        break;
      }
      case "interface_declaration":
      case "type_alias_declaration":
      case "enum_declaration": {
        const name = n.childForFieldName("name")?.text;
        if (name) mk(name, n.type.split("_")[0], n);
        break;
      }
      case "call_expression":
      case "call": {
        const fn = n.childForFieldName("function");
        const dyn = !isPy ? moduleSpecOf(n) : null; // import("./x") e require("./x") são imports, não chamadas
        if (dyn) { imports.push(dyn); break; }
        const c = calleeOf(fn);
        if (c) calls.push({ callerId: owner?.id ?? null, callee: c.name, obj: c.obj, file });
        break;
      }
      case "import_statement": {
        if (isPy) {
          const m = n.text.match(/import\s+([\w.]+)/);
          if (m) imports.push(m[1]);
        } else {
          const src = n.childForFieldName("source")?.text.replace(/['"]/g, "");
          if (src) {
            imports.push(src);
            const clause = n.namedChildren.find((c) => c.type === "import_clause");
            for (const c of clause?.namedChildren ?? []) {
              if (c.type === "identifier") bindings.push([c.text, src, "default"]);
              else if (c.type === "namespace_import") {
                const id = c.namedChildren.find((x) => x.type === "identifier");
                if (id) bindings.push([id.text, src, "*"]);
              } else if (c.type === "named_imports") {
                for (const sp of c.namedChildren) {
                  const nm = sp.type === "import_specifier" ? sp.childForFieldName("name")?.text : null;
                  if (nm) bindings.push([sp.childForFieldName("alias")?.text ?? nm, src, nm]);
                }
              }
            }
          }
        }
        break;
      }
      case "import_from_statement": {
        const m = n.text.match(/from\s+([.\w]+)\s+import\s+\(?([\s\S]+?)\)?\s*$/);
        if (m) {
          imports.push(m[1]);
          for (const part of m[2].split(",")) {
            const [nm, al] = part.trim().split(/\s+as\s+/);
            if (nm && nm !== "*") bindings.push([al ?? nm, m[1], nm]);
          }
        }
        break;
      }
    }
    for (const c of n.namedChildren) walk(c, nextOwner, nextCls);
  };
  walk(root, null, null);
  return { syms, calls, imports, bindings };
}

/**
 * Resolve um import para um arquivo indexado: relativo ("./foo", "../a/b", ".mod") ou por alias ("$lib/a", "@/a", "#x/a";
 * ver aliases.ts). Pacote externo (react, zod…) não casa com nada indexado e volta null.
 */
function resolveImport(from: string, spec: string, known: Set<string>, aliases?: Aliases): string | null {
  const dir = path.posix.dirname(from);
  let bases: string[];
  if (spec.startsWith(".")) {
    if (from.endsWith(".py")) {
      const dots = spec.match(/^\.+/)![0].length;
      const rest = spec.slice(dots).replace(/\./g, "/");
      bases = [path.posix.normalize(path.posix.join(dir, ...Array(dots - 1).fill(".."), rest))];
    } else bases = [path.posix.normalize(path.posix.join(dir, spec))];
  } else bases = aliases ? aliasCandidates(aliases.forFile(from), spec) : [];
  for (const raw of bases) {
    const base = raw.replace(/\.(m|c)?jsx?$/, "");
    const cands = [base, ...INDEXED_EXTENSIONS.map((e) => base + e), ...INDEXED_EXTENSIONS.map((e) => `${base}/index${e}`), `${base}/__init__.py`];
    const hit = cands.find((c) => known.has(c));
    if (hit) return hit;
  }
  return null;
}

const INDEXER_VERSION = "v10";
/** Reexports (`export { x } from`) ficam na lista de bindings com este prefixo no nome local: ":" não existe em identificador, então não colide. */
const REEXPORT = "export:";
/** Nome local do export default do arquivo (binding sem módulo): ":" não existe em identificador. */
const DEFAULT_EXPORT = "export-default:";
/** Quem faz as chamadas soltas no corpo do módulo (scripts, setup, `if __name__ == "__main__"`). Só existe nos arquivos que têm alguma. */
const TOP_NAME = "<módulo>";
const TYPE_KINDS = new Set(["class", "interface", "struct", "trait", "enum", "module", "type"]);
const JS_LIKE_RE = /\.(m|c)?[jt]sx?$|\.py$|\.svelte$|\.vue$|\.astro$/;
const SEP = "\t";

export interface IndexOptions { full?: boolean; onProgress?: (m: string) => void }
export interface IndexStats {
  files: number; symbols: number; calls: number; imports: number;
  added: number; changed: number; removed: number; unchanged: number;
  /** Markdown (Doc/Secao/LIGA/CITA); mdChanged = docs adicionados+alterados+removidos nesta rodada. */
  docs?: number; secoes?: number; ligas?: number; citas?: number; linksQuebrados?: number; mdChanged?: number;
}

interface StoredFile { hash: string; calls: string[]; imports: string[]; bindings: string[] }

const EXT_GLOB = INDEXED_EXTENSIONS.map((e) => e.slice(1)).join(",");
const EXT_RE = new RegExp(`\\.(${INDEXED_EXTENSIONS.map((e) => e.slice(1)).join("|")})$`);
/** Pastas que nunca entram, mesmo que estejam no git. */
const HARD_IGNORE = ["**/node_modules/**", "**/dist/**", "**/build/**", "**/.git/**", "**/.brito/**", "**/__pycache__/**", "**/*.d.ts", "**/.venv/**",
  "**/target/**", "**/vendor/**", "**/obj/**", "**/.gradle/**", "**/*.pb.go", "**/*.g.cs", "**/*.Designer.cs"];
const HARD_IGNORE_RE = /(^|\/)(node_modules|dist|build|\.git|\.brito|__pycache__|\.venv|target|vendor|obj|\.gradle)(\/|$)|\.d\.ts$|\.pb\.go$|\.g\.cs$|\.Designer\.cs$/;

/**
 * Arquivos que o git considera parte do projeto: rastreados + novos que não estão no .gitignore. Assim o grafo não
 * indexa o que o projeto ignora (gerado, vendorizado, privado), em qualquer linguagem. null = não é repositório git,
 * git indisponível ou `BRITO_INDEX_IGNORED=1` (indexa tudo, como antes).
 */
function gitListed(root: string): string[] | null {
  if (process.env.BRITO_INDEX_IGNORED === "1") return null;
  const r = spawnSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null;
  return r.stdout.split("\0").filter(Boolean);
}

async function sourceFiles(root: string): Promise<string[]> {
  const viaGit = gitListed(root);
  // `ls-files -c` ainda cita arquivo rastreado que foi apagado do disco: confere se existe.
  if (viaGit) return viaGit.filter((f) => EXT_RE.test(f) && !HARD_IGNORE_RE.test(f) && fs.existsSync(path.join(root, f)));
  return fg([`**/*.{${EXT_GLOB}}`], { cwd: root, ignore: HARD_IGNORE });
}

/** O hash de cada arquivo inclui a assinatura dos aliases dele: editar o tsconfig reindexa só quem depende dele. */
async function scan(root: string, aliases: Aliases) {
  const files = await sourceFiles(root);
  const out = new Map<string, { src: string; hash: string }>();
  for (const rel of files) {
    let src: string;
    try { src = fs.readFileSync(path.join(root, rel), "utf8"); } catch { continue; } // ilegível (OneDrive, travado, permissão): ignora
    if (src.length > 1_000_000) continue;
    out.set(rel, { src, hash: crypto.createHash("sha1").update(src).digest("hex") + ":" + INDEXER_VERSION + ":" + aliases.forFile(rel).signature });
  }
  return out;
}

const count = async (store: GraphStore, q: string) => Number((await store.run(q))[0].n);

/**
 * Indexação incremental: só reparseia arquivos cujo hash mudou. As arestas (CALLS/IMPORTS)
 * são recalculadas em memória a partir dos dados brutos guardados em cada File e aplicadas
 * como diff contra o banco.
 */
export async function indexProject(root: string, store: GraphStore, opts: IndexOptions = {}): Promise<IndexStats> {
  const release = await acquireIndexLock(root, opts.onProgress);
  try {
    const code = await indexProjectLocked(root, store, opts);
    const md = await indexSections(root, store, opts);
    return { ...code, docs: md.docs, secoes: md.secoes, ligas: md.ligas, citas: md.citas, linksQuebrados: md.unresolved, mdChanged: md.added + md.changed + md.removed };
  } finally { release(); }
}

/**
 * Só um indexador por projeto de cada vez (o banco solta o lock entre consultas, então sem isto dois
 * indexadores se intercalariam e criariam os mesmos arquivos). Quem chega depois espera e, ao entrar,
 * encontra o trabalho feito: o diff incremental fica vazio.
 */
async function acquireIndexLock(root: string, onProgress?: (m: string) => void): Promise<() => void> {
  const dir = path.join(root, ".brito");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "index.lock");
  let warned = false;
  for (;;) {
    try {
      fs.writeFileSync(file, `${process.pid} ${Date.now()}`, { flag: "wx" });
      return () => { try { fs.rmSync(file, { force: true }); } catch { /* já removido */ } };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      const [pid, ts] = (() => { try { return fs.readFileSync(file, "utf8").split(" ").map(Number); } catch { return [NaN, NaN]; } })();
      const alive = (() => { try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === "EPERM"; } })();
      if (!alive || (Number.isFinite(ts) && Date.now() - ts > 30 * 60_000)) { fs.rmSync(file, { force: true }); continue; } // dono morreu ou travou
      if (!warned) { onProgress?.("outro Brito está indexando este projeto; aguardando…"); warned = true; }
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

async function indexProjectLocked(root: string, store: GraphStore, opts: IndexOptions = {}): Promise<IndexStats> {
  const aliases = new Aliases(root);
  const current = await scan(root, aliases);
  if (opts.full) await store.clearCode();

  const stored = new Map<string, StoredFile>();
  for (const r of await store.run("MATCH (f:File) RETURN f.path AS path, f.hash AS hash, f.calls AS calls, f.imports AS imports, f.bindings AS bindings")) {
    stored.set(r.path, { hash: r.hash, calls: r.calls ?? [], imports: r.imports ?? [], bindings: r.bindings ?? [] });
  }

  const added: string[] = [], changed: string[] = [], removed: string[] = [];
  for (const [p, { hash }] of current) {
    const old = stored.get(p);
    if (!old) added.push(p);
    else if (old.hash !== hash) changed.push(p);
  }
  for (const p of stored.keys()) if (!current.has(p)) removed.push(p);
  const unchanged = current.size - added.length - changed.length;

  const totals = async (): Promise<Pick<IndexStats, "files" | "symbols" | "calls" | "imports">> => ({
    files: await count(store, "MATCH (f:File) RETURN count(f) AS n"),
    symbols: await count(store, "MATCH (s:Symbol) RETURN count(s) AS n"),
    calls: await count(store, "MATCH ()-[r:CALLS]->() RETURN count(r) AS n"),
    imports: await count(store, "MATCH ()-[r:IMPORTS]->() RETURN count(r) AS n"),
  });
  const delta = { added: added.length, changed: changed.length, removed: removed.length, unchanged };
  if (!added.length && !changed.length && !removed.length) return { ...(await totals()), ...delta };

  opts.onProgress?.(`+${added.length} ~${changed.length} -${removed.length} (=${unchanged}), atualizando grafo…`);

  // 1. Remove versões antigas (DETACH apaga DEFINES/CALLS/IMPORTS ligados).
  for (const p of [...removed, ...changed]) {
    await store.run("MATCH (s:Symbol {file:$p}) DETACH DELETE s", { p });
    await store.run("MATCH (f:File {path:$p}) DETACH DELETE f", { p });
    stored.delete(p);
  }

  // 2. Parseia e grava só o que mudou.
  for (const rel of [...added, ...changed]) {
    const { src, hash } = current.get(rel)!;
    const ext = path.extname(rel);
    // Componente (.svelte/.vue/.astro): o parser vê só os blocos de script; o template vira chamadas de um símbolo próprio.
    const sfc = SFC_EXT.has(ext) ? splitSfc(src, ext) : null;
    const lang: Lang = sfc ? (sfc.tsx ? "tsx" : "typescript") : EXT[ext];
    let info: { syms: Sym[]; calls: Call[]; imports: string[]; bindings: Binding[] };
    if (MD_EXT.has(ext.toLowerCase())) { // markdown: sem parser, só estrutura e links
      info = { ...extractMarkdown(src, rel), calls: [], bindings: [] };
    } else {
      const tree = (await getParser(lang)).parse(sfc ? sfc.script : src);
      info = isExtraLang(lang) ? extractLang(tree.rootNode, lang, rel) : extract(tree.rootNode, lang, rel);
      tree.delete();
    }
    // Chamada fora de qualquer função não tinha dono e era descartada. Vira chamada de um símbolo do módulo, mas só se o alvo é
    // algo do arquivo ou importado (console.log e afins não criam símbolo).
    const own = new Set(info.syms.map((s) => s.name.split(".").pop()!));
    const bound = new Set(info.bindings.map((b) => b[0]));
    const top = info.calls.filter((c) => !c.callerId && (own.has(c.callee) || bound.has(c.callee) || bound.has(c.obj)));
    for (const c of top) c.callerId = `${rel}::${TOP_NAME}:1`; // o símbolo só nasce na resolução, se alguma chamada achar alvo no projeto
    if (sfc) {
      const name = componentName(rel);
      const comp: Sym = { id: `${rel}::${name}:1`, name, kind: "component", file: rel, startLine: 1, endLine: src.split("\n").length };
      const known = new Set([...info.syms.filter((s) => s.kind === "function" || s.kind === "class").map((s) => s.name), ...info.bindings.map((b) => b[0])]);
      for (const callee of templateCalleeNames(sfc.template, known)) info.calls.push({ callerId: comp.id, callee, obj: "", file: rel });
      info.syms.push(comp);
    }
    const calls = [...new Set(info.calls.filter((c) => c.callerId).map((c) => [c.callerId, c.callee, c.obj].join(SEP)))];
    const bindings = [...new Set(info.bindings.map((b) => b.join(SEP)))];
    await store.run("CREATE (:File {path:$p, lang:$l, hash:$h, calls:$c, imports:$i, bindings:$b})", { p: rel, l: sfc ? ext.slice(1) : lang, h: hash, c: calls, i: [...new Set(info.imports)], b: bindings });
    for (const s of info.syms) { // símbolo e DEFINES numa query só: metade das idas ao banco
      await store.run("MATCH (f:File {path:$f}) CREATE (f)-[:DEFINES]->(:Symbol {id:$id, name:$n, kind:$k, file:$f, startLine:$s, endLine:$e})", { id: s.id, n: s.name, k: s.kind, f: s.file, s: s.startLine, e: s.endLine });
    }
    stored.set(rel, { hash, calls, imports: [...new Set(info.imports)], bindings });
    await store.yieldIfWaited(); // dá a vez a outra sessão que só quer consultar
  }

  // 3. Recalcula arestas desejadas em memória (sem parsear) e aplica diff.
  const known = new Set(stored.keys());
  const projectIndex = new ProjectIndex(root, known);
  const wikiIndex = new WikiIndex(known);
  const idIndex = new IdIndex((await store.run("MATCH (s:Symbol) WHERE s.kind = 'tag' AND s.name STARTS WITH 'id:' RETURN s.file AS file, s.name AS name")).map((r) => ({ file: String(r.file), name: String(r.name) })));
  /** Arquivos que um import pode designar: vários em linguagens de pacote (Go, Java/Kotlin com wildcard), no máximo um em TS/Python. */
  const resolveAll = (from: string, spec: string): string[] => {
    if (spec.startsWith(WIKI_PREFIX)) return wikiIndex.resolve(spec);
    if (spec.startsWith(IDREF_PREFIX)) return idIndex.resolve(spec);
    const r = projectIndex.resolve(from, spec);
    if (r) return r;
    const one = resolveImport(from, spec, known, aliases);
    return one ? [one] : [];
  };
  const byName = new Map<string, { id: string; file: string; method: boolean }[]>();
  const symByFile = new Map<string, Map<string, string[]>>();
  const shortByFile = new Map<string, Map<string, string[]>>();
  const typesByName = new Map<string, { name: string; file: string }[]>();
  for (const r of await store.run("MATCH (s:Symbol) RETURN s.id AS id, s.name AS name, s.kind AS kind, s.file AS file")) {
    const short = String(r.name).split(".").pop()!;
    (byName.get(short) ?? byName.set(short, []).get(short)!).push({ id: r.id, file: r.file, method: r.kind === "method" });
    const m = symByFile.get(r.file) ?? symByFile.set(r.file, new Map()).get(r.file)!;
    (m.get(r.name) ?? m.set(r.name, []).get(r.name)!).push(r.id);
    const sm = shortByFile.get(r.file) ?? shortByFile.set(r.file, new Map()).get(r.file)!;
    (sm.get(short) ?? sm.set(short, []).get(short)!).push(r.id);
    if (TYPE_KINDS.has(r.kind)) {
      const key = String(r.name).toLowerCase();
      (typesByName.get(key) ?? typesByName.set(key, []).get(key)!).push({ name: r.name, file: r.file });
    }
  }
  const lookup = (file: string, name: string) => symByFile.get(file)?.get(name) ?? [];
  /** Símbolo pelo nome curto, ignorando a classe (Strings.trim importado como `trim`). Só para linguagens que aninham métodos em tipos. */
  const lookupShort = (file: string, name: string) => symByFile.has(file) ? shortByFile.get(file)?.get(name) ?? [] : [];
  const jsLike = (file: string) => JS_LIKE_RE.test(file);
  const clsOf = (callerName: string) => (callerName.includes(".") ? callerName.split(".")[0] : null);
  /**
   * `repo.load()` / `Repo.create()` / `_userService.find()`: casa o receptor com um tipo do projeto pelo nome (sem `_`/`m_`,
   * sem diferenciar caixa) e procura o método nele. Só vale com poucos candidatos; é heurística, sem inferência de tipos.
   */
  const viaTypeName = (obj: string, callee: string): string[] => {
    const cands = typesByName.get(obj.replace(/^(m?_+|m(?=[A-Z]))/, "").toLowerCase()) ?? [];
    if (!cands.length || cands.length > 3) return [];
    return cands.flatMap((c) => lookup(c.file, `${c.name}.${callee}`));
  };

  const bindingsOf = new Map<string, Map<string, { spec: string; imported: string }>>();
  for (const [file, f] of stored) {
    const m = new Map<string, { spec: string; imported: string }>();
    for (const raw of f.bindings) { const [local, spec, imported] = raw.split(SEP); m.set(local, { spec, imported }); }
    bindingsOf.set(file, m);
  }

  /**
   * Onde `name` está definido de verdade, seguindo reexports (`export { x } from`, `export * from`) a partir de `file`.
   * Sem isto um import via barrel não achava o símbolo e caía na heurística por nome, que erra quando o nome se repete.
   */
  const definedAt = (file: string, name: string, seen = new Set<string>()): { file: string; name: string }[] => {
    if (lookup(file, name).length) return [{ file, name }];
    const key = file + SEP + name;
    if (seen.has(key)) return [];
    seen.add(key);
    const bs = bindingsOf.get(file);
    if (!bs) return [];
    const out: { file: string; name: string }[] = [];
    const named = bs.get(REEXPORT + name);
    if (named) for (const tf of resolveAll(file, named.spec)) out.push(...definedAt(tf, named.imported === "default" ? (defaultNameOf(tf) ?? name) : named.imported, seen));
    if (!out.length) for (const [local, b] of bs) if (local.startsWith(`${REEXPORT}*:`)) for (const tf of resolveAll(file, b.spec)) out.push(...definedAt(tf, name, seen));
    return out;
  };
  /** Nome real do export default de `file` (seguindo `export { default } from` / `export { default as default }`). */
  const defaultNameOf = (file: string, seen = new Set<string>()): string | null => {
    if (seen.has(file)) return null;
    seen.add(file);
    const bs = bindingsOf.get(file);
    const own = bs?.get(DEFAULT_EXPORT);
    if (own) return own.imported;
    const re = bs?.get(REEXPORT + "default");
    if (re) for (const tf of resolveAll(file, re.spec)) { const n = re.imported === "default" ? defaultNameOf(tf, seen) : re.imported; if (n) return n; }
    return null;
  };
  const lookupVia = (file: string, name: string) => definedAt(file, name).flatMap((t) => lookup(t.file, t.name));

  /** Fallback por nome: só aceita se o conjunto de candidatos for pequeno. */
  const heuristic = (file: string, callee: string, member: boolean) => {
    // chamada `x.foo()` só pode ser método; `foo()` só pode ser função/classe
    const targets = (byName.get(callee) ?? []).filter((t) => t.method === member);
    const local = targets.filter((t) => t.file === file);
    const pool = local.length ? local : targets;
    return pool.length > 3 ? [] : pool.map((t) => t.id);
  };

  /** Ordem: import explícito → this/self → mesmo arquivo → tipo pelo nome → heurística por nome. */
  const resolveCall = (file: string, callerId: string, callee: string, obj: string): string[] => {
    const binds = bindingsOf.get(file)!;
    const callerName = callerId.slice(callerId.indexOf("::") + 2, callerId.lastIndexOf(":"));
    if (!obj) {
      const b = binds.get(callee);
      if (b) {
        const tfs = resolveAll(file, b.spec);
        if (!tfs.length && !b.spec.startsWith(".")) return []; // pacote externo (não é relativo nem alias do projeto)
        const want = b.imported === "default" ? callee : b.imported;
        let ids = tfs.flatMap((tf) => lookupVia(tf, b.imported === "default" ? (defaultNameOf(tf) ?? callee) : b.imported));
        if (!ids.length && !jsLike(file)) ids = tfs.flatMap((tf) => lookupShort(tf, want));
        return ids.length ? ids : heuristic(file, callee, false); // re-export/barrel: cai no fallback
      }
      const own = lookup(file, callee);
      return own.length ? own : heuristic(file, callee, false);
    }
    if (obj === "@") { // chamada solta dentro de classe: método da própria classe, senão função/import, senão herdado (por nome)
      const cls = clsOf(callerName);
      const own = cls ? lookup(file, `${cls}.${callee}`) : [];
      if (own.length) return own;
      const free = resolveCall(file, callerId, callee, "");
      return free.length ? free : heuristic(file, callee, true);
    }
    if (obj === "this" || obj === "self") {
      const cls = clsOf(callerName);
      const ids = cls ? lookup(file, `${cls}.${callee}`) : [];
      return ids.length ? ids : heuristic(file, callee, true);
    }
    const b = binds.get(obj);
    if (b) {
      const tfs = resolveAll(file, b.spec);
      if (!tfs.length && !b.spec.startsWith(".")) return []; // fs.readFileSync, z.string()…
      const ids = tfs.flatMap((tf) => lookupVia(tf, callee).concat(b.imported === "*" ? [] : definedAt(tf, b.imported).flatMap((t) => lookup(t.file, `${t.name}.${callee}`))));
      if (ids.length) return ids;
    }
    const typed = viaTypeName(obj, callee);
    return typed.length ? typed : heuristic(file, callee, true);
  };

  const wantCalls = new Set<string>();
  const wantImports = new Set<string>();
  for (const [file, f] of stored) {
    for (const raw of f.calls) {
      const [callerId, callee, obj] = raw.split(SEP);
      for (const id of resolveCall(file, callerId, callee, obj ?? "")) if (id !== callerId) wantCalls.add(callerId + SEP + id);
    }
    for (const spec of f.imports) {
      for (const target of resolveAll(file, spec)) if (target !== file) wantImports.add(file + SEP + target);
    }
  }
  const haveCalls = new Set((await store.run("MATCH (a:Symbol)-[:CALLS]->(b:Symbol) RETURN a.id AS a, b.id AS b")).map((r) => r.a + SEP + r.b));
  const haveImports = new Set((await store.run("MATCH (a:File)-[:IMPORTS]->(b:File) RETURN a.path AS a, b.path AS b")).map((r) => r.a + SEP + r.b));

  // Símbolos de módulo: criados aqui, só para quem tem aresta de chamada resolvida (console.log, pacote externo e afins ficam sem).
  for (const k of wantCalls) {
    const callerId = k.slice(0, k.indexOf(SEP));
    if (!callerId.endsWith(`::${TOP_NAME}:1`)) continue;
    const file = callerId.slice(0, callerId.indexOf("::"));
    if (lookup(file, TOP_NAME).length) continue;
    const lines = current.get(file)?.src.split("\n").length ?? 1;
    await store.run("MATCH (f:File {path:$f}) CREATE (f)-[:DEFINES]->(:Symbol {id:$id, name:$n, kind:'toplevel', file:$f, startLine:1, endLine:$e})", { id: callerId, n: TOP_NAME, f: file, e: lines });
    (symByFile.get(file) ?? symByFile.set(file, new Map()).get(file)!).set(TOP_NAME, [callerId]);
  }
  for (const k of wantCalls) if (!haveCalls.has(k)) { const [a, b] = k.split(SEP); await store.run("MATCH (x:Symbol {id:$a}), (y:Symbol {id:$b}) CREATE (x)-[:CALLS]->(y)", { a, b }); }
  for (const k of haveCalls) if (!wantCalls.has(k)) { const [a, b] = k.split(SEP); await store.run("MATCH (x:Symbol {id:$a})-[r:CALLS]->(y:Symbol {id:$b}) DELETE r", { a, b }); }
  for (const k of wantImports) if (!haveImports.has(k)) { const [a, b] = k.split(SEP); await store.run("MATCH (x:File {path:$a}), (y:File {path:$b}) CREATE (x)-[:IMPORTS]->(y)", { a, b }); }
  for (const k of haveImports) if (!wantImports.has(k)) { const [a, b] = k.split(SEP); await store.run("MATCH (x:File {path:$a})-[r:IMPORTS]->(y:File {path:$b}) DELETE r", { a, b }); }

  // Módulo que deixou de ter chamada resolvida (o alvo sumiu): o símbolo some junto.
  await store.run("MATCH (s:Symbol {kind:'toplevel'}) WHERE NOT EXISTS { MATCH (s)-[:CALLS]->(:Symbol) } DETACH DELETE s");

  return { ...(await totals()), ...delta };
}
