import assert from "node:assert/strict";
import net from "node:net";
import { test } from "node:test";
import "../src/tools/interact.js";
import { startApprovalServer } from "../src/agent/approval.js";
import { ClaudeSession } from "../src/agent/claude-cli.js";
import { alwaysLoaded } from "../src/mcp/server.js";
import { execTool, type ToolContext } from "../src/tools/registry.js";

const Q = { question: "Qual banco?", options: [{ label: "SQLite" }, { label: "Postgres" }] };
const ctx = (question?: ToolContext["question"]) => ({ root: ".", question }) as ToolContext;

const call = (sock: string, req: unknown) => new Promise<any>((resolve, reject) => {
  const c = net.connect(sock, () => c.write(JSON.stringify(req) + "\n"));
  let buf = "";
  c.on("data", (d) => { buf += d; }).on("end", () => resolve(JSON.parse(buf))).on("error", reject);
});

test("ask_user devolve a resposta, e segue sem ela quando não há janela ou o usuário pula", async () => {
  assert.equal((await execTool("ask_user", Q, ctx(async () => "SQLite"))).text, "Resposta do usuário: SQLite");
  assert.match((await execTool("ask_user", Q, ctx(async () => null))).text, /não respondeu/);
  assert.match((await execTool("ask_user", Q, ctx())).text, /não respondeu/);
  assert.equal((await execTool("ask_user", { ...Q, options: [{ label: "só uma" }] }, ctx())).isError, true);
});

test("socket de aprovação: pergunta nunca vira permissão, e o plano chega inteiro", async () => {
  const asks: any[] = [];
  const s = startApprovalServer({ ask: async (q, o) => { asks.push(o); return false; }, question: async (q) => q.options[1].label });
  try {
    assert.deepEqual(await call(s.path, { question: Q }), { answer: "Postgres" });
    assert.deepEqual(await call(s.path, { question: { question: "x" } }), { answer: null });
    assert.equal(asks.length, 0);
    assert.equal((await call(s.path, { tool_name: "ExitPlanMode", input: { plan: "# plano" } })).allow, false);
    assert.deepEqual(asks[0], { force: true, plan: "# plano" });
    await call(s.path, { tool_name: "Bash", input: { command: "ls" } });
    assert.equal(asks[1].plan, undefined);
  } finally { s.close(); }
});

test("as tools da janela só são ligadas no app desktop", () => {
  const args = (desktopUi: boolean) => (new ClaudeSession({ root: ".", approvalSock: "/x", stats: "", mcpCommand: { command: "n", args: [] }, desktopUi }) as any).args("oi") as string[];
  const on = args(true), off = args(false);
  assert.ok(on.includes("mcp__brito__ask_user") && on.includes("AskUserQuestion"));
  assert.ok(on.some((a) => a.includes('"BRITO_DESKTOP_UI":"1"')));
  assert.ok(!off.some((a) => /ask_user|AskUserQuestion|BRITO_DESKTOP_UI/.test(a)));
  assert.ok(alwaysLoaded("ask_user") && alwaysLoaded("todo_write"));
});
