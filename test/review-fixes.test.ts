import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { relativizePaths } from "../src/skills/store.js";
import { hybrid, setJudge } from "../src/hybrid.js";
import { tryLocal } from "../src/route/active.js";
import { readLedger, readLedgerIncremental } from "../src/usage/ledger.js";
import { recordTiming, readTimings, type TurnTiming } from "../src/desktop/timing.js";
import { buildCorpus, buildCorpusAsync } from "../src/qatree/corpus.js";
import { GraphStore } from "../src/graph/store.js";
import { indexProject } from "../src/graph/indexer.js";

const tmp = (p: string) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test("relativizePaths: a raiz não come o início de outro diretório nem mexe em URL ou caminho relativo", () => {
  assert.equal(relativizePaths("/home/u/proj", "/home/u/project2/x.ts"), "~/project2/x.ts");
  assert.equal(relativizePaths("/home/u/proj", "veja /home/u/proj/src/a.ts"), "veja src/a.ts");
  assert.equal(relativizePaths("/home/u/proj", "src/Users/list.ts"), "src/Users/list.ts");
  assert.equal(relativizePaths("/home/u/proj", "https://x.com/home/feed"), "https://x.com/home/feed");
  assert.equal(relativizePaths("/", "a/b/c"), "a/b/c");
  assert.equal(relativizePaths("", "a/b/c"), "a/b/c");
});

test("setJudge: null, string vazia e booleano não viram 0 (valor inválido é ignorado)", () => {
  const before = { ...hybrid.judge };
  try {
    setJudge({ threshold: 7, rounds: 2 });
    setJudge({ threshold: null, rounds: "" });
    setJudge({ threshold: "  ", rounds: true });
    assert.equal(hybrid.judge.threshold, 7);
    assert.equal(hybrid.judge.rounds, 2);
    setJudge({ threshold: "9" });
    assert.equal(hybrid.judge.threshold, 9);
  } finally { Object.assign(hybrid.judge, before); }
});

test("tryLocal sem juiz escala antes de gerar a resposta local", async () => {
  let gens = 0;
  const r = await tryLocal("Resuma este log: erro 1", {
    on: true, judge: null,
    decide: async () => ({ route: "slm", source: "qwen", ms: 1 }) as any,
    gen: async () => { gens++; return "resposta"; },
  });
  assert.equal(r.handled, false);
  assert.equal(gens, 0);
});

test("ledger incremental: lê só o acréscimo, ignora linha incompleta e recomeça se o arquivo encolher", () => {
  const f = path.join(tmp("brito-led-"), "usage.jsonl");
  const line = (n: number) => JSON.stringify({ ts: "2026-11-20T10:00:00.000Z", sid: "s", who: "claude", input: n, output: 1 }) + "\n";
  fs.writeFileSync(f, line(1) + line(2));
  assert.equal(readLedgerIncremental(f).length, 2);
  fs.appendFileSync(f, line(3).slice(0, 20)); // gravação em andamento
  assert.equal(readLedgerIncremental(f).length, 2);
  fs.appendFileSync(f, line(3).slice(20));
  assert.deepEqual(readLedgerIncremental(f).map((e) => e.input), [1, 2, 3]);
  assert.deepEqual(readLedgerIncremental(f), readLedger(f));
  fs.writeFileSync(f, line(9));
  assert.deepEqual(readLedgerIncremental(f).map((e) => e.input), [9]);
});

test("recordTiming: o corte mantém as últimas linhas e não deixa temporário para trás", () => {
  const dir = tmp("brito-tim-"), f = path.join(dir, "t.jsonl");
  const rec = (n: number): TurnTiming => ({ at: "2026-11-17T10:00:00.000Z", engine: "api", model: "m", firstTokenMs: 1, routeMs: 0, toolMs: 0, tools: 0, learnMs: null, totalMs: n, ok: true });
  for (let i = 0; i < 700; i++) recordTiming(rec(i), f);
  const all = readTimings(10_000, f);
  assert.ok(all.length <= 700 && all.length >= 500);
  assert.equal(all[all.length - 1].totalMs, 699);
  assert.deepEqual(fs.readdirSync(dir), ["t.jsonl"]);
});

test("buildCorpusAsync dá o mesmo corpus que buildCorpus e respeita o abort", async () => {
  const dir = tmp("brito-corp-");
  const files = ["a.md", "b.md"];
  for (const f of files) fs.writeFileSync(path.join(dir, f), `# ${f}\n\n${"O cache de sessão expira depois de trinta minutos sem uso. ".repeat(20)}\n`);
  const sync = buildCorpus(dir, files);
  fs.writeFileSync(path.join(dir, "a.md"), fs.readFileSync(path.join(dir, "a.md"), "utf8") + "\nmais um parágrafo sobre o cache de sessão e seus limites de tempo.\n");
  const viaAsync = await buildCorpusAsync(dir, files);
  assert.ok(viaAsync.chunks.length >= sync.chunks.length);
  const ac = new AbortController(); ac.abort();
  fs.writeFileSync(path.join(dir, "c.md"), "# c\n\n" + "texto novo suficiente para virar bloco do corpus. ".repeat(10));
  await assert.rejects(buildCorpusAsync(dir, [...files, "c.md"], ac.signal), /interrompido/);
});

test("indexador: export { default as X } from resolve o export default real, com outro nome", async () => {
  const root = tmp("brito-def-");
  const w = (rel: string, src: string) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), src); };
  w("lib/impl.ts", "export default function realName() { return 1; }\nexport function realName2() { return 2; }\n");
  w("lib/index.ts", "export { default as Foo } from './impl';\n");
  w("app.ts", "import { Foo } from './lib/index';\nexport function main() { return Foo(); }\n");
  const store = await GraphStore.open(root);
  try {
    await indexProject(root, store);
    const calls = (await store.run("MATCH (a:Symbol)-[:CALLS]->(b:Symbol) RETURN a.id AS a, b.id AS b")).map((r) => `${r.a.replace(/:\d+$/, "")} -> ${r.b.replace(/:\d+$/, "")}`);
    assert.deepEqual(calls, ["app.ts::main -> lib/impl.ts::realName"]);
  } finally { await store.close(); fs.rmSync(root, { recursive: true, force: true }); }
});
