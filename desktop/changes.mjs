// Alterações ainda não commitadas de um projeto (painel "Alterações"). Nada aqui escreve no repositório.
// Sem dependência do Electron (testável).
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MAX_NEW_FILES = 200;
const MAX_NEW_BYTES = 200_000;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // base do diff num repositório sem commit

/** Texto de um arquivo novo; null se for binário, grande demais ou não for um arquivo comum (um link não é seguido). */
function newFileText(file) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_NEW_BYTES) return null;
    const text = fs.readFileSync(fd, "utf8");
    return text.includes("\0") ? null : text;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/** Diff contra o último commit + arquivos novos: { diff, untracked: [{ path, text }], more } ou { error }. */
export async function gitChanges(root) {
  // fsmonitor, textconv e ext-diff executariam programas definidos na configuração do repositório
  const git = (...args) => new Promise((resolve, reject) => execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false", ...args],
    { cwd: root, maxBuffer: 8 * 1024 * 1024, timeout: 15000, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }, (e, out) => (e ? reject(e) : resolve(out))));
  if (path.resolve(root) === path.resolve(os.homedir())) return { error: "Abra um projeto para ver as alterações." };
  try { await git("rev-parse", "--is-inside-work-tree"); } catch { return { error: "Este projeto não usa git." }; }
  try {
    const base = await git("rev-parse", "--verify", "-q", "HEAD").then((s) => s.trim(), () => EMPTY_TREE);
    // o banco do grafo não é trabalho do usuário
    const diff = await git("diff", "--no-color", "--no-ext-diff", "--no-textconv", "--relative", "--src-prefix=a/", "--dst-prefix=b/", base, "--", ".", ":(exclude).brito/graph*");
    const names = (await git("ls-files", "-z", "-o", "--exclude-standard")).split("\0").filter((p) => p && !p.startsWith(".brito/graph"));
    const untracked = names.slice(0, MAX_NEW_FILES).map((p) => ({ path: p, text: newFileText(path.join(root, p)) }));
    return { diff, untracked, more: names.length - untracked.length };
  } catch (e) {
    return { error: e.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "Alterações grandes demais para mostrar aqui." : `O git falhou: ${String(e.message ?? e).slice(0, 200)}` };
  }
}
