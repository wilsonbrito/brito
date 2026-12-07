import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
// @ts-ignore módulo JS do app desktop, sem tipos
import { gitChanges } from "../desktop/changes.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "brito-changes-"));
const repo = () => {
  const dir = tmp();
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...a], { cwd: dir, stdio: "pipe" });
  git("init", "-q");
  return { dir, git };
};

test("alterações: diff contra o último commit e arquivos novos, sem os ignorados", async () => {
  const { dir, git } = repo();
  fs.writeFileSync(path.join(dir, "a.txt"), "um\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), "fora.txt\n");
  git("add", "."); git("commit", "-qm", "x");
  fs.writeFileSync(path.join(dir, "a.txt"), "dois\n");
  fs.writeFileSync(path.join(dir, "ação.txt"), "novo\n");
  fs.writeFileSync(path.join(dir, "fora.txt"), "x");
  fs.writeFileSync(path.join(dir, "bin.dat"), "a\0b");
  fs.writeFileSync(path.join(dir, "grande.txt"), "x".repeat(200_001));
  const r = await gitChanges(dir);
  assert.match(r.diff, /^-um$/m);
  assert.match(r.diff, /^\+dois$/m);
  const byName = Object.fromEntries(r.untracked.map((u: any) => [u.path.normalize("NFC"), u.text]));
  assert.deepEqual(byName, { "ação.txt": "novo\n", "bin.dat": null, "grande.txt": null });
});

test("alterações: repositório sem commit mostra o que está no índice", async () => {
  const { dir, git } = repo();
  fs.writeFileSync(path.join(dir, "a.txt"), "um\n");
  git("add", ".");
  assert.match((await gitChanges(dir)).diff, /^\+um$/m);
});

test("alterações: um link novo não é seguido para fora do projeto", { skip: process.platform === "win32" }, async () => {
  const { dir } = repo();
  const secret = path.join(tmp(), "segredo.txt");
  fs.writeFileSync(secret, "segredo");
  fs.symlinkSync(secret, path.join(dir, "link.txt"));
  assert.deepEqual((await gitChanges(dir)).untracked, [{ path: "link.txt", text: null }]);
});

test("alterações: pasta sem git devolve um erro legível", async () => {
  assert.match((await gitChanges(tmp())).error, /não usa git/);
});
