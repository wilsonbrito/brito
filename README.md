# Brito

**English** · [Português](README.pt-BR.md)

> A coding agent for your terminal (`brito-cli`) and your desktop (a native app) that knows your codebase as a **graph** and learns your project's procedures as **skills you review**.

Brito is an agent for software development. Use it in the terminal (`brito-cli` on npm) or as a desktop app (an executable for macOS, Windows and Linux): same agent, same graph, same skills. Instead of grepping and reading files blindly, it keeps a **knowledge graph of your code** (symbols, who calls whom, who imports whom) and answers questions like *"what breaks if I change this?"* straight from the graph, in a fraction of a second. It also keeps **memory notes** and **skills**: reusable procedures learned from your own work, which only become active after **you** approve them.

![Brito answering a question with the code graph](docs/images/answer-with-graph.png)

*A real session on a small SvelteKit project: one question, two graph calls (0.1 s and 0.0 s), and an answer that already includes the `.svelte` components depending on the file. The status bar shows the real cost of the turn.*

## What's new in 0.20

- **`/usage` splits tokens between Claude and the local Qwen.** Session, today, last 7 days and all time, with the share of the volume the Qwen handled (estimated at ~4 characters/token, no cost). Stored in `~/.brito/usage.jsonl`; `BRITO_USAGE=off` disables it.

## What's new in 0.19

- **Hybrid mode (desktop): the local SLM and Claude work together.** A selector next to the model switches between **Claude** and **Hybrid**. In Hybrid, the route decider now acts: requests to condense, extract, translate or reformat a text that came in the message are answered by the local Qwen3-4B (no Claude tokens), while reasoning, code, project lookups, `@file` messages and anything uncertain go to Claude. Every message shows where it went. Needs `brito slm pull`; without the model, everything simply goes to Claude.
- **A cheap judge checks every local answer.** Haiku scores the Qwen answer 0-10 and lists the problems; below 7 the Qwen rewrites with that feedback (up to 2 rounds); if it still fails, the request goes to Claude together with the best draft and the critique. With no judge, no verdict or the judge offline, nothing local is delivered unchecked. Threshold, rounds and judge model are adjustable in **⚙ Configure → Modo Híbrido → Avançado**, which also shows tokens avoided, judge cost and latency (local vs. Claude).
- **Text projects work too (notes vaults, writing).** Brito detects the project type (or you pick it): in a text project the orchestrator plans sections instead of code tasks, the local model drafts, and every quotation in the produced files is checked **by code** against the project's sources, listing the ones that don't exist.
- **Question-and-answer tree in the chat, with a final answer.** `/arvore [--slm|--hibrido|--claude|--demo] [--gens 1-3] question` runs the tree without leaving the conversation: it shows a token estimate first (local = free, Claude = billed), updates progress in one line, and delivers a final answer with the sources and the real spend. In the tree tab, the roles are routed: the local model researches, Claude judges.
- **No more size limits on sources.** Quotation checking and the tree now read the whole project: before, files above 300 KB (the books) and anything past 400 files were silently skipped, so genuine quotations came out as "not found". The report now also says what it could not read (PDF/docx without a text file next to it).
- **Fix: accented file names.** The file listing used `git ls-files` without `-z`, which hid every accented name (over half the files in a Portuguese notes vault) from the `@file` picker, the tree and project-type detection.

Upgrading from 0.18: `npm i -g brito-cli@latest`, and update the desktop app to the same version (protocol 4: the app warns when it and the CLI are out of sync). Full details in the [CHANGELOG](CHANGELOG.md).

## What's new in 0.10

- **Read your project inside the desktop app.** Open the **Files** panel → **Project** tab: folder tree plus a reader for Markdown (front matter, task lists, tables, Obsidian callouts, `[[wikilinks]]`), syntax-highlighted code, images, **PDF, Word (.docx) and PowerPoint (.pptx)**. ` ```mermaid ` blocks render as diagrams. Paths the agent mentions in the chat (`src/cli.ts:120`) are clickable. It is read-only, and it only reads inside the project folders you added.
- **Bring your Claude Code setup.** Run `brito importar claude-code` to see what would come over (skills, subagents, `deny` rules). Nothing is written until you add `--aplicar`. Imported skills start "in trial" and go through the safety lint; `--desfazer` undoes it. Add `--incluir-allow` for `allow` rules and `--memoria` for the project memory. Credentials are never read.
- **Know which model writes good skills.** Every automatic skill now records its author. `/skills stats` shows, per model (local SLM vs. Claude), created / promoted / archived skills and the promotion rate, so you can decide whether a cheaper model is good enough.

Upgrading from 0.9: `npm i -g brito-cli@latest`, and update the desktop app to the same version (the app warns when it and the CLI are out of sync). Full details in the [CHANGELOG](CHANGELOG.md).

## Highlights

> **Upgrading to 0.6:** the graph engine changed from Kùzu (discontinued) to LadybugDB. The graph is rebuilt automatically on first use; your old `.brito/graph.kuzu` is kept. Brito asks once whether to copy your notes (memory) to the new graph, or run `brito migrar-notas` any time. Tests run in CI on macOS, Linux and Windows (use 0.6.1 or later on Windows/Linux). See the [CHANGELOG](CHANGELOG.md).

- **Graph-first exploration.** `graph_search`, `graph_context`, `graph_callers`, `graph_callees` and `graph_impact` answer "where is it, who uses it, what breaks" without reading whole files. The graph is embedded ([LadybugDB](https://github.com/LadybugDB/ladybug), fork mantido do Kùzu), local and incremental.
- **Wide coverage.** TypeScript/JavaScript, Python and the script blocks of `.svelte`, `.vue` and `.astro` components. Import aliases (`tsconfig` paths, `package.json` imports, SvelteKit's `$lib`) become real edges. Files ignored by `.gitignore` stay out.
- **Skills that learn on their own, on probation.** After a task that tripped or was corrected, Brito reflects and creates a skill *in trial* without interrupting you. A skill proves itself by use: 3 clean uses promote it, 2 stumbles archive it (recoverable). Anything risky, or any change to a skill you approved, still waits for your `/skills approve`. `BRITO_SKILLS=ask` restores approval-for-everything; `off` disables learning.
- **Safety rails for what gets learned.** A lint rejects secrets, credentials embedded in URLs, `curl | sh` and prompt-injection phrasing, and **warns about destructive commands** (see below).
- **Permission modes and rules.** manual, auto-edits, plan and "everything allowed" (`Shift+Tab` cycles them), plus `allow`/`deny` rules per command or path (see [Permission rules](#permission-rules)). Editing a file requires having read it in the session, unchanged since. Autonomous skills do not depend on the mode: they are created in trial and judged by results.
- **Two backends, one interface.** Use an Anthropic API key, or your Claude Code subscription through the `claude` CLI. Brito never reads or sends your subscription token.
- **Terminal or desktop app.** `npm i -g brito-cli` gives you the `brito` command; the desktop app is a native executable with a window (projects and sessions in a sidebar, chat, permission prompts), no Node or terminal needed. See [Install](#install).
- **Images.** Drag an image file into the prompt (or paste its path) and it is attached to the turn: PNG, JPEG, GIF or WebP, up to 5 MB.
- **Sessions in the desktop app.** Rename (click the title), pin and archive sessions; keep typing while Brito works and the messages queue up; answer its questions with buttons, approve the plan in a card, and see the git diff of your project in the **Changes** ("Alterações") panel. It notifies you when it finishes or needs you.
- **File preview in the desktop app (read-only).** The Files panel has a "Project" tab: repository tree plus a reader for Markdown (front matter, nested lists, task lists, tables, Obsidian callouts and `[[wikilinks]]`), syntax-highlighted code and images. Mermaid blocks render as diagrams; file paths cited in the chat (`src/cli.ts:120`) open the preview.
- **Import from Claude Code.** `brito importar claude-code` shows what it would bring (skills as "trial", subagents, `deny` rules; `--incluir-allow` and `--memoria` are opt-in) and writes only with `--aplicar`. `--desfazer` reverts. Credentials are never read.
- **Measuring the reflection.** Each automatic skill records the model that wrote it; `/skills stats` shows the promotion rate per model (local SLM vs. Claude).
- **Subagents.** `explore`, `plan` and `general` run in isolated contexts (read-only ones in parallel); add your own in `.brito/agents/*.md`.
- **MCP server.** `brito mcp-serve` exposes the graph, memory and skills to other MCP clients such as Claude Code. The query tools are marked `alwaysLoad`, so they are not hidden behind tool search.

## How it works

![Indexing once, then answering from the graph instead of grep and file reads](docs/images/graph-vs-grep.svg)

*The graph is built once and updated incrementally; a question like "what breaks if I change this?" becomes one or two graph calls.*

```mermaid
flowchart LR
    code["Your project<br/>.ts · .js · .py · .java · .kt · .go · .rb · .php · .cs · .rs · .svelte · .vue · .astro · .md"] -->|"tree-sitter<br/>incremental"| cg[("Code graph<br/>symbols · calls · imports")]
    cg <-->|"graph_search · graph_callers<br/>graph_impact · graph_context"| agent{{"Brito agent"}}
    mem[("Memory<br/>decisions · conventions")] <-->|"recall / remember"| agent
    agent -->|"after a complex task"| learn["Reflection"]
    learn -->|"creates"| trial["Skill in trial"]
    trial -->|"3 clean uses"| skills[("Skills<br/>.brito/skills")]
    trial -->|"2 stumbles or 21 idle days"| trash["Archived (.trash)"]
    learn -->|"risky or changes yours"| pending["Pending<br/>/skills approve"]
    pending --> skills
    skills -->|"skill_load"| agent
    trial -->|"skill_load"| agent
```

- **Code graph**: functions, classes, methods and components as nodes; `CALLS` and `IMPORTS` as edges. It re-parses only files whose hash changed and updates itself after edits.
- **Memory**: durable notes (decisions, conventions, bugs found) linked to files and symbols, retrieved with `recall`.
- **Skills**: step-by-step procedures for *your* project (commands, order, traps, how to verify). The agent loads one with `skill_load` before a task it covers.
- **Journal**: Brito remembers across sessions which tasks repeated, which is the best hint that a procedure is general and worth saving.

### Architecture at a glance

![Brito architecture: context, permissions, tools and subagents around the model](docs/images/architecture.svg)

*Everything the model sees or can do is one of eight components, grouped by role. The mono-spaced text is the real file or command; the pill says when it fires.*

## Skills that earn their place

![Skill lifecycle: task, reflection, trial or pending, active or archived](docs/images/skill-lifecycle.svg)

*The two paths a skill can take. Safe ones prove themselves in trial; risky ones wait for your approval.*

![Reviewing a pending skill, with a destructive-command warning](docs/images/skills-review.png)

0. **Autonomous path (default).** The reflection saves a new skill as *trial*, marked "(em teste)" in the index. Each turn that loads it counts as a win (no error-then-fix, no user correction) or a loss. 3 wins (and at most 1 loss per 3 wins) promote it; 2 losses without more wins, or 21 days unused, archive it to `.brito/skills/.trash`. Brito prints one line per promotion or archive. Limits: at most 3 new automatic skills a day, project scope only, and a weekly automatic consolidation that only touches automatic skills.
1. **Review path.** Skills with destructive commands, and changes to skills you approved, appear in `/skills pending`, flagged when they contain destructive commands.
2. `/skills approve <name>` shows the **whole body** and the lint warnings, then asks for confirmation. That confirmation is required even in "everything allowed" mode.
3. Approved skills are versioned (`history/`), ranked by use, and flagged when the files they cite no longer exist. `/skills consolidate` merges duplicates and prunes unused ones.
4. A skill can be project-scoped or **global** (valid in every project); `/skills promote` moves one to global.

The lint **rejects** secrets/tokens, absolute user paths, credentials in URLs (`user:password@host`), `curl | sh`, and instructions to override rules or skip approval. It **warns** (without blocking) about commands that destroy data: removing database or data files, `DROP`/`TRUNCATE`, `DELETE` without `WHERE`, migration resets, `git reset --hard`, force-push, Docker volume removal. A skill is a standing instruction, so a step that was only safe in the state of one moment must not silently become the default.

## Local model (optional)

`brito slm pull` downloads a small local model (Qwen3-4B-Instruct-2507 Q4_K_M, Apache-2.0) to `~/.brito/models` through the optional `node-llama-cpp` dependency. `brito slm` shows the status and `brito slm rm` deletes it. Once downloaded it is used for:

- **Skill learning**: the reflection runs locally with grammar-constrained JSON and falls back to the usual model on any failure.
- **`digest` tool**: a scout and refiner for long texts. The local model picks the blocks most related to your objective and proposes excerpts; code then checks every quote against the source and drops what is not there, so the main model gets a small markdown draft with verified quotes and page numbers.

- **Fallback when Claude runs out**: chain Claude → `qwen` profile → local SLM, with the full agent loop and tools (same permissions). It is temporary: after a window (the reset time reported by the error, else 10 min, or 60 min for quota/auth; `BRITO_FALLBACK_MINUTES` overrides) the next turn tries Claude again. `/fallback` shows when. A 4B model errs more with tools: use it to keep going, not for big tasks. `BRITO_SLM_FALLBACK=off` removes it from the chain; `BRITO_SLM_CTX` sets its context.
- **Context compaction on the local SLM**: when the conversation is compacted, the middle is summarized by the local SLM (chunked map-reduce) instead of Claude, saving tokens; on any failure it falls back to Claude. `/context` shows compactions and estimated tokens saved. `BRITO_SLM_COMPACT=off` disables it.
- **Route decider (shadow mode)**: the local SLM classifies each request as `claude`, `slm` or `tool` after the turn and logs it next to what the turn really needed; in **Hybrid mode** (desktop) it now acts and answers the simple ones locally, checked by a cheap judge (see What's new in 0.19); everywhere else it only observes. `/route` (or `/route all`) shows how much it would delegate and its expensive errors. Logs in `~/.brito/routing/`; `BRITO_ROUTE=off` disables it.

`BRITO_SLM=off` disables it; `BRITO_SLM_MODEL` points to another GGUF (`hf:` URI or file path).

## Install

### Terminal (`brito-cli`)

Requires Node >= 20. Developed on macOS; Linux should work. On Windows use `npm i -g brito-cli` (the `install.sh` script needs bash); install Git for Windows so the `bash` tool runs bash commands, otherwise it falls back to `cmd.exe` (override with `BRITO_SHELL`).

```bash
# from npm (the command is `brito`)
npm i -g brito-cli

# or one line
curl -fsSL https://raw.githubusercontent.com/wilsonbrito/brito/main/install.sh | bash

# or straight from GitHub
npm i -g github:wilsonbrito/brito

# or cloning
git clone https://github.com/wilsonbrito/brito && cd brito
npm install && npm run build && npm link
```

Pick a backend:

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # Anthropic API
# or: install Claude Code, run `claude` and /login — Brito will use your subscription
```

### Desktop app (executable)

The same agent in a window: projects and sessions in a sidebar, streaming chat with markdown and code copy, tool cards with diffs for edits, a pinned task list, permission prompts with a diff ("allow once / this session / always in this project"), and pickers for model, effort and permission mode. It needs neither Node nor a terminal (on Windows the code graph still needs Node.js 20+).

Beyond the chat: type `/` for commands and skills, `@` to pick project files (or drop files on the box), `Ctrl/Cmd+K` for the command palette (actions and full-text search across sessions), panels for Skills, Agents, the code Graph, Memory and Changed files, an engine badge (cloud / endpoint / local) with a fallback warning, light/dark theme and export to markdown.

![Brito desktop app answering a question with the code graph](docs/images/desktop-app.png)

*The desktop app on a small project: one question, one graph call (the collapsed "ran 1 command" line), and the answer as a table. The sidebar groups sessions by project; the footer shows the backend, the folder, the context size and the cost.*

Download it from the [Releases page](https://github.com/wilsonbrito/brito/releases):

| System | File |
|---|---|
| macOS | `Brito-<version>-macos-arm64.dmg` (Apple Silicon) or `-x64.dmg` (Intel): open it and drag Brito to Applications |
| Windows | `Brito-<version>-windows-x64-setup.exe` |
| Linux | `Brito-<version>-linux-x64.tar.gz`: extract it and run `./install.sh` (adds Brito to the applications menu) |

The builds are not signed with an Apple Developer ID or a Windows certificate, so macOS ("unidentified developer": right-click, then Open) and Windows SmartScreen warn on the first launch. macOS is the platform exercised the most; the Windows and Linux builds come from CI and have had less testing.

Like the terminal version, it uses `ANTHROPIC_API_KEY` when your shell exports it, otherwise your Claude Code subscription (`claude`, then `/login`). Opened from the Finder, the app reads your login shell to find them.

To build it yourself: `npm run desktop` (development), `npm run desktop:app` (macOS: installs `/Applications/Brito.app`) or `npm run desktop:dmg`.

## Quick start

```bash
cd your-project
brito                       # opens the REPL
brito "who calls parseConfig?"   # single prompt, no REPL
brito index                 # (re)index the graph; it is also kept up to date automatically
brito -c                    # resume the most recent session in this project
brito sessions              # list saved sessions; resume one with brito --resume <id>
brito slm pull              # (optional) download the local model used by digest and skill learning
brito query "MATCH (c:Symbol {kind:'component'})-[:CALLS]->(f:Symbol) RETURN c.file, f.name LIMIT 5"
```

A real `brito index` on the sample project above:

```
OK: 20 arquivos, 66 símbolos, 54 chamadas, 17 imports | +0 ~0 -0 =20 (28ms)
```

![Brito start screen](docs/images/startup.png)

### Inside the REPL

| Command | What it does |
|---|---|
| `/help` | list commands |
| `/model`, `/effort`, `/reasoning` | choose model, reasoning effort and thinking (session, global or once) |
| `/fallback` | shows the main model and the fallback (qwen), and whether the switch already happened |
| `/modo` or `Shift+Tab` | switch permission mode: manual → auto-edits → plan → bypass ("everything allowed") |
| `/skills` | list skills · `pending` · `approve <name>` · `reject <name>` · `consolidate` · `rm <name>` · `promote <name>` |
| `/permissions` | list permission rules · `allow <rule>` · `deny <rule>` |
| `/learn` | extract skills from the last turn now |
| `/grill-me`, `/grill-with-docs`, `/wayfinder`, `/grill-diff` | built-in manual skills: interview you until the idea is firm (`--um` = one question per message), also save decisions with `remember`, map big work and delegate, question the current diff |
| `/skills suggest <task>` | rank skills (built-ins included) by relevance to a task |
| `/agents`, `/tools`, `/index`, `/context` | inspect subagents, tools, the index and the context window |
| `!command` | run a shell command directly, without calling the model |
| `/todos` | show the session's task list (the agent keeps it with `todo_write` on multi-step tasks) |
| `/sessions` | list this project's saved sessions |
| `/clear`, `/exit` | start another conversation (the previous one stays saved), quit |

## What the graph indexes

- **Languages:** TypeScript/JavaScript (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`), Python (`.py`), backend languages — Java (`.java`), Kotlin (`.kt`), Go (`.go`), Ruby (`.rb`), PHP (`.php`), C# (`.cs`), Rust (`.rs`) — and the `.svelte`, `.vue` and `.astro` components. **Markdown (`.md`)** is indexed as a note graph (no tree-sitter): headings → `heading` symbols, frontmatter and `#tags` → `tag` symbols (`status:open`), `#123` mentions → `ref` symbols, and `[text](./b.md)` / `[[wikilinks]]` → file→file edges, so `graph_impact` on a note lists its backlinks. Frontmatter values that name another note (`pessoas: [ana]`) and numeric ids (`pendencias: [14]`) link too. For note vaults use `graph_notes_find` (filter by folder, field, date/number, links, `#N`), `graph_notes_backlinks` and `graph_notes_path` (follows relations between notes in one call; `{}` lists the vault's relations), no Cypher needed. On a real 318-note vault they cut ~28% of tokens (and ~48% of cost) at equal accuracy; see the CHANGELOG. In components Brito reads the script block(s) (and Astro's frontmatter) and records calls made from the template to functions the script declares or imports; each component becomes a `component` symbol.
- **Scope:** inside a git repository, only what git considers part of the project (tracked + untracked-but-not-ignored), so anything in `.gitignore` stays out. Outside git, or with `BRITO_INDEX_IGNORED=1`, it indexes by glob (still skipping `node_modules`, `dist`, `build`, `target`, `vendor`, `obj`, `.gradle`, `.venv`, `.brito`).
- **Imports:** relative and aliased. Resolves `paths`/`baseUrl` from `tsconfig.json`/`jsconfig.json` (following relative `extends`, like `.svelte-kit/tsconfig.json`), `package.json` `imports` (`#internal/*`) and SvelteKit's `$lib`. Configuration applies per file (nearest config), so monorepos work; editing a tsconfig re-indexes the affected files.
- **Backend languages:** the graph holds classes/interfaces/structs/traits/enums/modules, functions and methods (`Class.method`), calls and imports. Imports name a package, not a path, so Brito matches them against the end of your files' paths (`com.acme.Repo` ↔ `src/main/java/com/acme/Repo.java`; PHP PSR-4 namespaces; Rust `use crate::…`; Ruby `require`/`require_relative`; Go packages through the `go.mod` module path). External packages (`java.util`, `serde`, `github.com/gin-gonic/gin`) never match and create no edges. There is no type inference: a call like `userRepository.save()` is linked by matching the receiver name to a type in the project (`UserRepository`), `this`/`self`/receivers resolve to the enclosing class, and a bare call inside a class tries the class's own methods first.
- **Not yet:** `extends` by package (`@tsconfig/node20`), sibling-workspace `exports`, and function references without a call in a template (`onclick={fn}`). Calls are resolved statically with name-based fallbacks, so dynamic dispatch and reflection are not captured.

## Permission rules

To stop approving the same command every time (without resorting to "everything allowed"), declare rules in `.brito/settings.json` (per project, can be committed), `.brito/settings.local.json` (just you) or `~/.brito/settings.json` (all projects). The lists add up.

```json
{
  "permissions": {
    "allow": ["bash(npm test:*)", "bash(npm run typecheck)", "bash(git status:*)", "edit_file(src/**)"],
    "deny": ["bash(git push:*)", "bash(rm -rf*)", "read_file(.env*)"]
  }
}
```

- `tool` matches any use; `tool(pattern)` narrows it. In `bash`, `*` matches anything and a trailing `:*` matches the prefix alone or followed by arguments (`git status:*` allows `git status --short`, not `git statusx`). In paths, `*` does not cross directories and `**` does.
- **`allow` skips the prompt** in manual and auto-edits modes. Plan mode still blocks.
- **`deny` always blocks**, even in "everything allowed".
- A compound command is allowed only if **every piece** (`&&`, `||`, `;`, `|`) matches a rule: `bash(npm test*)` does not allow `npm test && rm -rf ~`. Commands with `$(...)`, backticks or redirection to a file are never allowed by a rule; `2>&1` and `> /dev/null` are fine.
- The rules also apply to the `claude` CLI's Bash, Edit and Write when Brito runs on your subscription.
- `/permissions` lists the rules; `/permissions allow bash(npm test:*)` writes to `.brito/settings.json`.

## Databases and other sensitive resources

Brito has **no database drivers and connects to nothing on its own**. When it needs to touch a database, it uses your project's own tooling through the shell, under the permission mode you chose. Because every project is different (a local file, a remote server, a container), declare the sensitive parts in `BRITO.md` (or `CLAUDE.md` / `AGENTS.md`), which is read into the system prompt:

```markdown
## Protected resources
- Database: local SQLite file `local.db` (never commit, never recreate).
  Test destructive changes on a copy: `cp local.db /tmp/test.db` and set `DATABASE_URL`.
  Schema changes: additive only, back up first (`cp local.db backups/pre-change.db`).
- Staging Postgres: connection string is in `$STAGING_DATABASE_URL` (read-only role). Never touch production.
```

- Credentials never belong in skills or notes: the lint rejects them. Cite the **name** of the environment variable instead.
- Prefer read-only roles and non-production environments when you give an agent database access.
- A proposed skill that contains a destructive command is highlighted at review time, so you decide whether it needs a guard (backup, copy, confirmation).

## OpenAI-compatible endpoint (e.g. Qwen on OCI)

> Full step-by-step (install, key, profile, and how to give people access to the repository, in Portuguese): [docs/GUIA-QWEN.md](docs/GUIA-QWEN.md).

Besides Claude, Brito runs on any model served through the OpenAI **Chat Completions** API (vLLM, OCI Generative AI, LiteLLM, Ollama…) with tool calling. Add a profile to `~/.brito/config.json`:

```json
{
  "providers": {
    "qwen": {
      "type": "openai",
      "label": "Qwen 27B (OCI)",
      "baseURL": "https://inference.generativeai.<region>.oci.oraclecloud.com/openai/v1",
      "model": "<model id; on OCI, the dedicated endpoint OCID>",
      "apiKeyEnv": "BRITO_QWEN_API_KEY",
      "contextWindow": 262144,
      "vision": false,
      "thinkingToggle": true
    }
  }
}
```

The key is **not** stored in the config: put it in the environment variable named by `apiKeyEnv`. Then:

```bash
brito --model qwen            # this session
/model qwen --global          # inside the REPL: make it the default
```

With a profile selected, **everything** goes to the endpoint: main agent, subagents (`explore` stops using Haiku), context summaries and skill learning; Brito starts without `ANTHROPIC_API_KEY` and without the `claude` CLI. `/reasoning none` turns the model's reasoning off (much faster answers on Qwen). `thinkingToggle: true` only for servers that accept `chat_template_kwargs` (vLLM/Qwen); without it `/reasoning none` has no effect, but no unknown parameter is sent. Images are only sent with `"vision": true`. Deliberate exception: `BRITO_EXPLORE_MODEL` still decides the `explore` subagent; a `BRITO_LEARN_MODEL` pointing at Claude is ignored while a profile is active. A broken profile in the config never falls back to Claude: Brito warns and stops. `/effort` stays exclusive to `claude` CLI mode, and a profile does not run inside the `claude` CLI (`/model` tells you to reopen with `--model`).

### Fallback to Qwen

With Claude as the main model (API or `claude` CLI), the `qwen` profile is the automatic fallback — always that one, no new config key. If Claude fails because of a **subscription limit, rate limit, credit, authentication, overload or network** error, Brito warns and redoes the request on Qwen with the conversation so far (tools that already ran stay in the history, so they are not repeated). In `claude` CLI mode the whole engine switches to Brito's own loop.

- The switch happens once per session and never reverts on its own: `/model <claude>` goes back to Claude (and the fallback can trigger again later).
- It does not switch on Ctrl+C or on content errors (invalid request, `max_tokens`, broken tool).
- Without `ANTHROPIC_API_KEY` and without the `claude` CLI, Brito opens straight on Qwen, with a warning. If the fallback is not ready, the usual error includes why (e.g. `BRITO_QWEN_API_KEY` is missing). An invalid `qwen` profile is still an error, never a silent fallback.
- `/fallback` shows the state. In the desktop app, send `/fallback` as a message; the status bar shows Qwen while the fallback is active.

### Orchestrator mode: Claude plans, Qwen implements

`/orquestrar on` keeps Claude as the main model but hands the implementation to an endpoint profile (`qwen` by default). Claude writes the spec and the task list to `spec/<feature>/spec.md` and `spec/<feature>/tasks.md` (`spec_save` tool), waits for your approval, and only then sends one task at a time to the `implement` tool, checking off in `tasks.md` the ones that pass its review. It loses its file-editing tools (`write_file`/`edit_file`, or `Edit`/`Write`/`MultiEdit`/`NotebookEdit` in `claude` CLI mode): its only write is `spec_save`, which can only write those two files. It keeps reading, the graph and `bash` to check the work.

**Desktop app.** The **work mode** selector next to the model switches between **Claude** and **Hybrid** (see What's new in 0.19); under Hybrid, a second selector chooses who writes the code: **Claude**, or the **local Qwen3-4B** (`brito slm pull` first; no tokens, but a 4B model is weaker on multi-step tasks, so Claude still reviews and the `verify` command runs). To use your own Qwen server, open **⚙ Configure → QWEN COM CHAVE**, fill in name, address, model and key, and click *Testar e salvar*: Brito tests the connection before saving, stores the key encrypted by the OS vault (never in `config.json`) and creates the `qwen` profile. Only `https://` addresses are accepted (`http://` for localhost and private networks). A `qwen` profile you wrote by hand is never overwritten.

- The implementer runs in an isolated context (it does not see the conversation), with the graph of the symbols passed in `focus`. Its edits and commands follow the permission mode, and in `claude` CLI mode they are approved in the terminal just like Claude's.
- When it finishes, the tool itself appends `git status --short`, `git diff --stat` and the output of the task's `verify` command, so Claude judges by what changed on disk, not by the implementer's report.
- `/orquestrar` shows the state; `/orquestrar off` turns it off; `/orquestrar modelo <profile>` picks another implementer profile (also `BRITO_IMPL_MODEL` or `implModel` in the config). They combine: `/orquestrar on modelo qwen`. With `--global`, what you asked for is saved in the config: `/orquestrar on --global` turns the mode on every time Brito starts (`orchestrator: true`), and `/orquestrar off --global` undoes it. The status bar shows `⚙ →qwen` while it is on. In the desktop app, use the "Implementa" picker.
- It only turns on with a valid profile, its key in the environment and a main model other than the implementer. If the main model becomes Qwen (fallback or `/model qwen`), the mode turns off with a warning.

## Configuration

`BRITO_MODEL`, `BRITO_EFFORT`, `BRITO_EXPLORE_MODEL`, `BRITO_LEARN_MODEL`, `BRITO_HOME` (where global skills and history live), `BRITO_CONFIG`, `BRITO_COLOR`, `BRITO_BANNER` (`compact` or `full`; default: full screen on windows of 95+ columns and 28+ rows), `BRITO_INDEX_IGNORED`, `BRITO_SKILL_MIN_TOOLS` (how long a turn must be to trigger reflection when nothing else does), `BRITO_SKILLS` (`auto` default, `ask`, `off`), `BRITO_SHELL` (shell used by the `bash` tool; on Windows defaults to Git Bash when installed).

Project data lives in `.brito/` (graph, project skills, agents) and global data in `~/.brito`. The graph, memory and skills stay on your machine; as with any coding agent, the code the model reads is sent to the model provider you configured.

## Limitations

- Early software (v0.5.0), one maintainer.
- The desktop app is young: a single window (no tabs yet), and no image attachments (drop files to reference them with `@path`). API-mode conversations from before this version are not resumed when you reopen the app (new ones are, from `.brito/sessions`).
- **The interface and the agent's default language are Brazilian Portuguese.** Translating them is a welcome contribution.
- Skill learning is a heuristic: it proposes, you decide. Expect some proposals to be rejected.

## Development

```bash
git clone https://github.com/wilsonbrito/brito && cd brito
npm install
npm run dev          # runs via tsx
npm run typecheck
npm test             # 190+ tests, including a real MCP server and a real REPL
```

| Path | What |
|---|---|
| `src/graph/` | indexer (tree-sitter), `.svelte/.vue/.astro` support, import aliases, Ladybug (Kùzu) store |
| `src/skills/` | store, lint, reflection, journal, consolidation |
| `src/agent/` | agent loop, prompts, subagents, `claude` CLI backend |
| `src/tools/` | graph, memory, skills, filesystem and shell tools |
| `src/mcp/` | MCP server |
| `src/repl.ts`, `src/ui/` | terminal interface |
| `src/desktop/` | `brito gui-serve`: the backend the desktop window talks to (JSON over stdio) |
| `desktop/` | Electron window and packaging (`package.mjs`); `npm run bundle` builds the single-file backend it uses |

## License

[PolyForm Noncommercial 1.0.0](LICENSE): free to use, study and modify for any noncommercial purpose (personal use, research, education, hobby, nonprofits). Commercial use is not permitted. This is source-available, not OSI open source. Need a commercial license? Open an issue.
