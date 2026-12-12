# Brito

[English](README.md) · **Português**

> Um agente de código para o seu terminal (`brito-cli`) e para o seu desktop (um app nativo) que conhece o seu projeto como um **grafo** e aprende os procedimentos dele como **skills que você revisa**.

O Brito é um agente para desenvolvimento de software. Use no terminal (`brito-cli` no npm) ou como app de desktop (um executável para macOS, Windows e Linux): o mesmo agente, o mesmo grafo, as mesmas skills. Em vez de dar `grep` e ler arquivos às cegas, ele mantém um **grafo de conhecimento do código** (símbolos, quem chama quem, quem importa quem) e responde perguntas como *"o que quebra se eu mudar isto?"* direto do grafo, em uma fração de segundo. Ele também guarda **notas de memória** e **skills**: procedimentos reutilizáveis aprendidos no seu próprio trabalho, que só passam a valer depois que **você** aprova.

![Brito respondendo uma pergunta com o grafo de código](docs/images/answer-with-graph.png)

*Uma sessão real num pequeno projeto SvelteKit: uma pergunta, duas consultas ao grafo (0,1 s e 0,0 s) e uma resposta que já inclui os componentes `.svelte` que dependem do arquivo. A barra de status mostra o custo real do turno.*

## Novidades da 0.20

- **`/usage` divide os tokens entre o Claude e o Qwen local.** Sessão, hoje, últimos 7 dias e desde o início, com a parcela do volume que ficou no Qwen (estimado em ~4 caracteres/token, sem custo). Fica em `~/.brito/usage.jsonl`; `BRITO_USAGE=off` desliga.

## Novidades da 0.19

- **Modo Híbrido (desktop): o SLM local e o Claude trabalham juntos.** Um seletor ao lado do modelo alterna entre **Claude** e **Híbrido**. No Híbrido, o decisor de destino passa a agir: pedidos de condensar, extrair, traduzir ou reformatar um texto que veio na mensagem são respondidos pelo Qwen3-4B local (sem tokens do Claude), enquanto raciocínio, código, consultas ao projeto, mensagens com `@arquivo` e qualquer dúvida vão ao Claude. Cada mensagem mostra para onde foi. Precisa de `brito slm pull`; sem o modelo, tudo simplesmente vai ao Claude.
- **Um juiz barato confere cada resposta local.** O Haiku dá nota de 0 a 10 à resposta do Qwen e lista os problemas; abaixo de 7 o Qwen reescreve com esse feedback (até 2 rodadas); se ainda reprovar, o pedido vai ao Claude junto com o melhor rascunho e a crítica. Sem juiz, sem veredito ou com o juiz fora do ar, nada local é entregue sem conferir. Limiar, rodadas e modelo do juiz são ajustáveis em **⚙ Configurar → Modo Híbrido → Avançado**, que também mostra tokens evitados, custo do juiz e latência (local × Claude).
- **Projetos de texto também funcionam (cofres de notas, escrita).** O Brito detecta o tipo do projeto (ou você escolhe): num projeto de texto o orquestrador planeja seções em vez de tasks de código, o modelo local redige, e toda citação dos arquivos produzidos é conferida **por código** contra as fontes do projeto, listando as que não existem.
- **Árvore de perguntas e respostas no chat, com resposta final.** `/arvore [--slm|--hibrido|--claude|--demo] [--gens 1-3] pergunta` roda a árvore sem sair da conversa: mostra antes uma estimativa de tokens (local = grátis, Claude = cobrado), atualiza o progresso numa linha e entrega uma resposta final com as fontes e o gasto real. Na aba da árvore, os papéis são roteados: o modelo local pesquisa e o Claude julga.
- **Chega de teto de tamanho nas fontes.** A conferência de citações e a árvore agora leem o projeto inteiro: antes, arquivos acima de 300 KB (os livros) e tudo depois de 400 arquivos eram pulados em silêncio, e citações verdadeiras saíam como "não encontradas". O relatório também diz o que não conseguiu ler (PDF/docx sem arquivo de texto ao lado).
- **Correção: nomes de arquivo com acento.** A listagem usava `git ls-files` sem `-z`, o que escondia todo nome acentuado (mais da metade dos arquivos de um cofre de notas em português) do `@arquivo`, da árvore e da detecção do tipo de projeto.

Atualizando da 0.18: `npm i -g brito-cli@latest` e atualize o app de desktop para a mesma versão (protocolo 4: o app avisa quando ele e a CLI estão fora de sincronia). Detalhes completos no [CHANGELOG](CHANGELOG.md).

## Novidades da 0.10

- **Leia o seu projeto dentro do app de desktop.** Abra o painel **Arquivos** → aba **Projeto**: árvore de pastas e um leitor de Markdown (frontmatter, tarefas, tabelas, callouts e `[[wikilinks]]` do Obsidian), código com realce e imagens. Blocos ` ```mermaid ` viram diagramas. Os caminhos que o agente cita no chat (`src/cli.ts:120`) são clicáveis. É só leitura, e só lê dentro das pastas que você adicionou como projeto.
- **Traga a sua configuração do Claude Code.** Rode `brito importar claude-code` para ver o que viria (skills, subagentes, regras `deny`). Nada é gravado até você adicionar `--aplicar`. As skills importadas começam "em teste" e passam pelo lint de segurança; `--desfazer` reverte. Use `--incluir-allow` para as regras `allow` e `--memoria` para a memória do projeto. Credenciais nunca são lidas.
- **Descubra qual modelo escreve boas skills.** Toda skill automática agora registra o autor. `/skills stats` mostra, por modelo (SLM local × Claude), skills criadas, promovidas e arquivadas e a taxa de promoção, para você decidir se um modelo mais barato basta.

Atualizando da 0.9: `npm i -g brito-cli@latest` e atualize o app de desktop para a mesma versão (o app avisa quando ele e a CLI estão fora de sincronia). Detalhes no [CHANGELOG](CHANGELOG.md).

## Destaques

> **Atualizando para a 0.6:** o motor do grafo mudou do Kùzu (descontinuado) para o LadybugDB. O grafo é reconstruído sozinho no primeiro uso; o seu `.brito/graph.kuzu` antigo é mantido. O Brito pergunta uma vez se copia as suas notas (memória) para o grafo novo, ou rode `brito migrar-notas` quando quiser. Os testes rodam no CI em macOS, Linux e Windows (use a 0.6.1 ou posterior no Windows/Linux). Veja o [CHANGELOG](CHANGELOG.md).

- **Exploração guiada pelo grafo.** `graph_search`, `graph_context`, `graph_callers`, `graph_callees` e `graph_impact` respondem "onde está, quem usa, o que quebra" sem ler arquivos inteiros. O grafo é embutido ([LadybugDB](https://github.com/LadybugDB/ladybug), fork mantido do Kùzu), local e incremental.
- **Cobertura ampla.** TypeScript/JavaScript, Python e os blocos de script de componentes `.svelte`, `.vue` e `.astro`. Aliases de import (`paths` do tsconfig, `imports` do package.json, `$lib` do SvelteKit) viram arestas de verdade. O que o `.gitignore` ignora fica de fora.
- **Skills que aprendem sozinhas, em período de teste.** Depois de uma tarefa em que algo tropeçou ou foi corrigido, o Brito reflete e cria uma skill *em teste* sem te interromper. A skill se prova pelo uso: 3 usos limpos a promovem, 2 tropeços a arquivam (recuperável). O que é arriscado, ou qualquer mudança numa skill que você aprovou, continua esperando o seu `/skills approve`. `BRITO_SKILLS=ask` volta a pedir aprovação para tudo; `off` desliga o aprendizado.
- **Proteções sobre o que é aprendido.** Um lint rejeita segredos, credenciais embutidas em URL, `curl | sh` e frases de injeção de prompt, e **avisa sobre comandos destrutivos** (veja abaixo).
- **Modos e regras de permissão.** manual, auto-edições, plano e "tudo liberado" (`Shift+Tab` alterna), mais regras `allow`/`deny` por comando ou caminho (veja [Regras de permissão](#regras-de-permissão)). Editar um arquivo exige tê-lo lido na sessão, sem mudanças desde então. As skills autônomas não dependem do modo: nascem em teste e são julgadas pelo resultado.
- **Dois backends, uma interface.** Use uma chave da API da Anthropic ou a sua assinatura do Claude Code pela CLI `claude`. O Brito nunca lê nem envia o token da sua assinatura.
- **Terminal ou app de desktop.** `npm i -g brito-cli` instala o comando `brito`; o app de desktop é um executável nativo com janela (projetos e sessões numa barra lateral, chat, pedidos de permissão), sem precisar de Node nem de terminal. Veja [Instalação](#instalação).
- **Imagens.** Arraste um arquivo de imagem para o prompt (ou cole o caminho) e ele é anexado ao turno: PNG, JPEG, GIF ou WebP, até 5 MB.
- **Sessões no app de desktop.** Renomeie (clique no título), fixe e arquive sessões; continue escrevendo enquanto o Brito trabalha e as mensagens entram na fila; responda às perguntas dele com botões, aprove o plano num cartão e veja o diff do git no painel **Alterações**. Ele avisa quando termina ou precisa de você.
- **Preview de arquivos no desktop (somente leitura).** O painel Arquivos tem a aba "Projeto": árvore do repositório e leitor de Markdown (frontmatter, listas aninhadas, tarefas, tabelas, callouts e `[[wikilinks]]` do Obsidian), código com realce e imagens. Blocos Mermaid viram diagrama; caminhos citados no chat (`src/cli.ts:120`) abrem o preview.
- **Importar do Claude Code.** `brito importar claude-code` mostra o que traria (skills em teste, subagentes, regras `deny`; `--incluir-allow` e `--memoria` são opcionais) e só grava com `--aplicar`. `--desfazer` reverte. Credenciais nunca são lidas.
- **Medição da reflexão.** Cada skill automática registra o modelo que a gerou; `/skills stats` mostra a taxa de promoção por modelo (SLM local × Claude).
- **Subagentes.** `explore`, `plan` e `general` rodam em contextos isolados (os somente-leitura, em paralelo); crie os seus em `.brito/agents/*.md`.
- **Servidor MCP.** `brito mcp-serve` expõe grafo, memória e skills a outros clientes MCP, como o Claude Code. As tools de consulta são marcadas `alwaysLoad`, para não ficarem escondidas atrás da busca de tools.

## Como funciona

![Indexação uma vez, depois respostas vindas do grafo em vez de grep e leitura de arquivos](docs/images/graph-vs-grep.pt-BR.svg)

*O grafo é construído uma vez e atualizado de forma incremental; uma pergunta como "o que quebra se eu mudar isto?" vira uma ou duas chamadas ao grafo.*

```mermaid
flowchart LR
    code["Seu projeto<br/>.ts · .js · .py · .java · .kt · .go · .rb · .php · .cs · .rs · .svelte · .vue · .astro · .md"] -->|"tree-sitter<br/>incremental"| cg[("Grafo de código<br/>símbolos · chamadas · imports")]
    cg <-->|"graph_search · graph_callers<br/>graph_impact · graph_context"| agent{{"Agente Brito"}}
    mem[("Memória<br/>decisões · convenções")] <-->|"recall / remember"| agent
    agent -->|"após uma tarefa complexa"| learn["Reflexão"]
    learn -->|"propõe"| pending["Skills pendentes"]
    pending -->|"/skills approve<br/>você decide"| skills[("Skills<br/>.brito/skills")]
    skills -->|"skill_load"| agent
```

- **Grafo de código**: funções, classes, métodos e componentes como nós; `CALLS` e `IMPORTS` como arestas. Só reparseia os arquivos cujo hash mudou e se atualiza sozinho após edições.
- **Memória**: notas duráveis (decisões, convenções, bugs descobertos) ligadas a arquivos e símbolos, recuperadas com `recall`.
- **Skills**: procedimentos passo a passo para o *seu* projeto (comandos, ordem, armadilhas, como verificar). O agente carrega uma com `skill_load` antes de uma tarefa que ela cobre.
- **Journal**: o Brito lembra entre sessões quais tarefas se repetiram, o melhor indício de que um procedimento é geral e vale guardar.

### Arquitetura em uma imagem

![Arquitetura do Brito: contexto, permissões, ferramentas e subagentes ao redor do modelo](docs/images/architecture.pt-BR.svg)

*Tudo o que o modelo vê ou pode fazer é um dos oito componentes, agrupados por papel. O texto em monoespaçado é o arquivo ou comando real; a etiqueta diz quando ele entra em ação.*

## Skills que merecem o lugar

![Ciclo de vida da skill: tarefa, reflexão, teste ou pendente, ativa ou arquivada](docs/images/skill-lifecycle.pt-BR.svg)

*Os dois caminhos de uma skill. As seguras se provam em teste; as arriscadas esperam a sua aprovação.*

![Revisando uma skill pendente, com aviso de comando destrutivo](docs/images/skills-review.png)

0. **Caminho autônomo (padrão).** A reflexão grava a skill nova como *em teste*, marcada "(em teste)" no índice. Cada turno que a carrega conta como vitória (sem erro→conserto nem correção do usuário) ou falha. 3 vitórias (e no máximo 1 falha a cada 3 vitórias) a promovem; 2 falhas sem mais vitórias, ou 21 dias sem uso, a arquivam em `.brito/skills/.trash`. O Brito imprime uma linha a cada promoção ou arquivamento. Limites: no máximo 3 skills automáticas novas por dia, só no escopo do projeto, e uma consolidação semanal automática que só mexe em skills automáticas.
1. **Caminho de revisão.** Skills com comandos destrutivos, e mudanças em skills que você aprovou, aparecem em `/skills pending`, sinalizadas quando contêm comandos destrutivos.
2. `/skills approve <nome>` mostra o **corpo inteiro** e os avisos do lint, e pede confirmação. Essa confirmação é exigida mesmo no modo "tudo liberado".
3. Skills aprovadas são versionadas (`history/`), ranqueadas por uso e sinalizadas quando os arquivos que citam deixam de existir. `/skills consolidate` junta duplicadas e poda as sem uso.
4. Uma skill pode ser do projeto ou **global** (vale em todos os projetos); `/skills promote` move uma para global.

O lint **rejeita** segredos/tokens, caminhos absolutos do usuário, credenciais em URL (`usuario:senha@host`), `curl | sh` e instruções para sobrepor regras ou pular aprovação. Ele **avisa** (sem bloquear) sobre comandos que destroem dados: apagar arquivos de banco ou de dados, `DROP`/`TRUNCATE`, `DELETE` sem `WHERE`, reset de migrações, `git reset --hard`, force push, remoção de volumes do Docker. Uma skill é uma instrução permanente, então um passo que só era seguro no estado de um momento não pode virar o padrão em silêncio.

## Modelo local (opcional)

`brito slm pull` baixa um modelo local pequeno (Qwen3-4B-Instruct-2507 Q4_K_M, Apache-2.0) para `~/.brito/models`, pela dependência opcional `node-llama-cpp`. `brito slm` mostra o status e `brito slm rm` o apaga. Depois de baixado, ele é usado em:

- **Aprendizado de skills**: a reflexão roda localmente com JSON restrito por gramática e cai no modelo de sempre se algo falhar.
- **Tool `digest`**: batedor e refinador de textos longos. O modelo local escolhe os blocos mais ligados ao seu objetivo e propõe trechos; o código confere cada citação contra a fonte e descarta o que não existe, e o modelo principal recebe um rascunho pequeno em markdown com citações verificadas e números de página.

- **Fallback quando o Claude acaba**: cadeia Claude → perfil `qwen` → SLM local, com o loop completo do agente e as tools (mesmas permissões). É temporário: passada a janela (o horário de reset que o erro informa, senão 10 min, ou 60 min para cota/auth; `BRITO_FALLBACK_MINUTES` sobrepõe) o próximo turno tenta o Claude de novo. O `/fallback` mostra quando. Um modelo de 4B erra mais com tools: use para continuar, não para tarefas grandes. `BRITO_SLM_FALLBACK=off` tira o SLM da cadeia; `BRITO_SLM_CTX` define o contexto.
- **Compactação de contexto no SLM local**: ao compactar a conversa, o meio é resumido pelo SLM local (map-reduce em fatias) em vez do Claude, poupando tokens; em qualquer falha volta ao Claude. O `/context` mostra as compactações e os tokens poupados estimados. `BRITO_SLM_COMPACT=off` desliga.
- **Decisor de destino (modo sombra)**: o SLM local classifica cada pedido como `claude`, `slm` ou `tool` depois do turno e grava ao lado do que o turno realmente exigiu; no **modo Híbrido** (desktop) ele agora age e responde localmente os pedidos simples, conferidos por um juiz barato (veja as Novidades da 0.19); nos demais lugares só observa. `/route` (ou `/route all`) mostra quanto ele delegaria e os erros caros. Registros em `~/.brito/routing/`; `BRITO_ROUTE=off` desliga.

`BRITO_SLM=off` desliga; `BRITO_SLM_MODEL` aponta para outro GGUF (URI `hf:` ou caminho de arquivo).

## Instalação

### Terminal (`brito-cli`)

Requer Node >= 20. Desenvolvido no macOS; no Linux deve funcionar, no Windows não foi testado.

```bash
# pelo npm (o comando é `brito`)
npm i -g brito-cli

# ou uma linha
curl -fsSL https://raw.githubusercontent.com/wilsonbrito/brito/main/install.sh | bash

# ou direto do GitHub
npm i -g github:wilsonbrito/brito

# ou clonando
git clone https://github.com/wilsonbrito/brito && cd brito
npm install && npm run build && npm link
```

Escolha um backend:

```bash
export ANTHROPIC_API_KEY=sk-ant-...      # API da Anthropic
# ou: instale o Claude Code, rode `claude` e /login — o Brito usa a sua assinatura
```

### App de desktop (executável)

O mesmo agente numa janela: projetos e sessões numa barra lateral, chat com streaming, markdown e copiar código, cartões de ferramenta com diff nas edições, lista de tarefas fixa, pedidos de permissão com diff ("permitir uma vez / nesta sessão / sempre neste projeto") e seletores de modelo, esforço e modo de permissão. Não exige Node nem terminal (no Windows o grafo de código ainda precisa do Node.js 20+).

Além do chat: `/` abre comandos e skills, `@` escolhe arquivos do projeto (ou arraste arquivos para o campo), `Ctrl/Cmd+K` abre a paleta (ações e busca em todas as sessões), há painéis de Skills, Agentes, Grafo de código, Memória e Arquivos alterados, selo do motor (nuvem / endpoint / local) com aviso de fallback, tema claro/escuro e exportação em markdown.

![App de desktop do Brito respondendo uma pergunta com o grafo de código](docs/images/desktop-app.png)

*O app de desktop num projeto pequeno: uma pergunta, uma chamada ao grafo (a linha recolhida "executou 1 comando") e a resposta em tabela. A barra lateral agrupa as sessões por projeto; o rodapé mostra o backend, a pasta, o tamanho do contexto e o custo.*

Baixe na [página de Releases](https://github.com/wilsonbrito/brito/releases):

| Sistema | Arquivo |
|---|---|
| macOS | `Brito-<versão>-macos-arm64.dmg` (Apple Silicon) ou `-x64.dmg` (Intel): abra e arraste o Brito para Aplicativos |
| Windows | `Brito-<versão>-windows-x64-setup.exe` |
| Linux | `Brito-<versão>-linux-x64.tar.gz`: extraia e rode `./install.sh` (coloca o Brito no menu de aplicativos) |

Os pacotes não são assinados com Apple Developer ID nem com certificado do Windows, então o macOS ("desenvolvedor não identificado": botão direito, depois Abrir) e o SmartScreen do Windows avisam na primeira abertura. O macOS é a plataforma mais testada; os pacotes de Windows e Linux saem do CI e foram menos exercitados.

Como na versão de terminal, ele usa a `ANTHROPIC_API_KEY` se o seu shell a exporta; senão, a sua assinatura do Claude Code (`claude`, depois `/login`). Aberto pelo Finder, o app lê o seu shell de login para encontrá-las.

Para compilar você mesmo: `npm run desktop` (desenvolvimento), `npm run desktop:app` (macOS: instala `/Applications/Brito.app`) ou `npm run desktop:dmg`.

## Começando

```bash
cd seu-projeto
brito                       # abre o REPL
brito "quem chama parseConfig?"   # prompt único, sem REPL
brito index                 # (re)indexa o grafo; ele também se mantém atualizado sozinho
brito -c                    # retoma a sessão mais recente deste projeto
brito sessoes               # lista as sessões salvas; retome uma com brito --resume <id>
brito slm pull              # (opcional) baixa o modelo local usado por digest e pelo aprendizado de skills
brito query "MATCH (c:Symbol {kind:'component'})-[:CALLS]->(f:Symbol) RETURN c.file, f.name LIMIT 5"
```

Um `brito index` real no projeto de exemplo acima:

```
OK: 20 arquivos, 66 símbolos, 54 chamadas, 17 imports | +0 ~0 -0 =20 (28ms)
```

![Tela inicial do Brito](docs/images/startup.png)

### Dentro do REPL

| Comando | O que faz |
|---|---|
| `/help` | lista os comandos |
| `/model`, `/effort`, `/reasoning` | escolhem modelo, esforço de raciocínio e thinking (sessão, global ou uma vez) |
| `/fallback` | mostra o modelo principal e o fallback (qwen), e se a troca já aconteceu |
| `/modo` ou `Shift+Tab` | troca o modo de permissão: manual → auto-edições → plano → tudo liberado |
| `/skills` | lista skills · `pending` · `approve <nome>` · `reject <nome>` · `consolidate` · `rm <nome>` · `promote <nome>` |
| `/permissions` | lista as regras de permissão · `allow <regra>` · `deny <regra>` |
| `/learn` | extrai skills do último turno agora |
| `/grill-me`, `/grill-with-docs`, `/wayfinder`, `/grill-diff` | skills manuais embutidas: entrevista até a ideia ficar firme (`--um` = uma pergunta por mensagem), também grava decisões com `remember`, mapeia trabalho grande e delega, questiona o diff atual |
| `/skills suggest <tarefa>` | ranqueia as skills (embutidas inclusive) por relevância para a tarefa |
| `/agents`, `/tools`, `/index`, `/context` | inspecionam subagentes, tools, o índice e a janela de contexto |
| `!comando` | roda um comando no shell direto, sem chamar o modelo |
| `/todos` | mostra a lista de tarefas da sessão (o agente a mantém com `todo_write` em tarefas de vários passos) |
| `/sessions` | lista as sessões salvas deste projeto |
| `/clear`, `/exit` | começa outra conversa (a anterior continua salva), sai |

## O que o grafo indexa

- **Linguagens:** TypeScript/JavaScript (`.ts .tsx .mts .cts .js .jsx .mjs .cjs`), Python (`.py`), linguagens de backend — Java (`.java`), Kotlin (`.kt`), Go (`.go`), Ruby (`.rb`), PHP (`.php`), C# (`.cs`), Rust (`.rs`) — e os componentes `.svelte`, `.vue` e `.astro`. **Markdown (`.md`)** entra como grafo de notas (sem tree-sitter): headings viram símbolos `heading`, frontmatter e `#tags` viram `tag` (`status:aberta`), menções `#123` viram `ref`, e `[texto](./b.md)` / `[[wikilinks]]` viram arestas arquivo→arquivo; `graph_impact` numa nota lista os backlinks. Valores de frontmatter que nomeiam outra nota (`pessoas: [ana]`) e ids numéricos (`pendencias: [14]`) também ligam. Para vaults de notas use `graph_notes_find` (filtro por pasta, campo, data/número, links, `#N`), `graph_notes_backlinks` e `graph_notes_path` (segue relações entre notas em uma chamada; `{}` lista as relações do vault), sem Cypher. Num vault real de 318 notas cortaram ~28% dos tokens (e ~48% do custo) com o mesmo acerto; veja o CHANGELOG. Nos componentes o Brito lê o(s) bloco(s) de script (e o frontmatter do Astro) e registra as chamadas feitas no template a funções que o script declara ou importa; cada componente vira um símbolo `component`.
- **Escopo:** em um repositório git, só o que o git considera parte do projeto (rastreados + novos não ignorados), então o que está no `.gitignore` não entra. Fora do git, ou com `BRITO_INDEX_IGNORED=1`, indexa por glob (ainda sem `node_modules`, `dist`, `build`, `target`, `vendor`, `obj`, `.gradle`, `.venv`, `.brito`).
- **Imports:** relativos e por alias. Resolve `paths`/`baseUrl` do `tsconfig.json`/`jsconfig.json` (seguindo `extends` relativo, como o `.svelte-kit/tsconfig.json`), `imports` do `package.json` (`#interno/*`) e o `$lib` do SvelteKit. A configuração vale por arquivo (a mais próxima), então monorepos funcionam; editar um tsconfig reindexa os arquivos afetados.
- **Linguagens de backend:** o grafo guarda classes/interfaces/structs/traits/enums/módulos, funções e métodos (`Classe.metodo`), chamadas e imports. Nelas o import nomeia um pacote, não um caminho; o Brito casa o especificador com o final do caminho dos seus arquivos (`com.acme.Repo` ↔ `src/main/java/com/acme/Repo.java`; namespaces PSR-4 do PHP; `use crate::…` do Rust; `require`/`require_relative` do Ruby; pacotes Go pelo módulo do `go.mod`). Pacote externo (`java.util`, `serde`, `github.com/gin-gonic/gin`) nunca casa e não gera aresta. Não há inferência de tipos: `userRepository.save()` é ligado casando o nome do receptor com um tipo do projeto (`UserRepository`), `this`/`self`/receiver resolvem para a classe que contém a chamada, e uma chamada solta dentro de classe tenta primeiro os métodos da própria classe.
- **Ainda não:** `extends` por pacote (`@tsconfig/node20`), `exports` de workspaces vizinhos e referências de função sem chamada em um template (`onclick={fn}`). As chamadas são resolvidas estaticamente, com fallback por nome, então despacho dinâmico e reflexão não são capturados.

## Regras de permissão

Para não aprovar o mesmo comando toda vez (nem precisar do "tudo liberado"), declare regras em `.brito/settings.json` (do projeto, pode ir para o git), `.brito/settings.local.json` (só seu) ou `~/.brito/settings.json` (todos os projetos). As listas se somam.

```json
{
  "permissions": {
    "allow": ["bash(npm test:*)", "bash(npm run typecheck)", "bash(git status:*)", "edit_file(src/**)"],
    "deny": ["bash(git push:*)", "bash(rm -rf*)", "read_file(.env*)"]
  }
}
```

- `tool` vale para qualquer uso; `tool(padrão)` restringe. Em `bash`, `*` casa qualquer coisa e `:*` no fim casa o prefixo sozinho ou com argumentos (`git status:*` libera `git status --short`, não `git statusx`). Em caminhos, `*` não cruza diretórios e `**` cruza.
- **`allow` dispensa a pergunta** nos modos manual e auto-edições. O modo plano continua bloqueando.
- **`deny` bloqueia sempre**, inclusive no "tudo liberado".
- Um comando composto só é liberado se **cada pedaço** (`&&`, `||`, `;`, `|`) casar com uma regra: `bash(npm test*)` não libera `npm test && rm -rf ~`. Comandos com `$(...)`, crases ou redirecionamento para arquivo nunca são liberados por regra; `2>&1` e `> /dev/null` podem.
- As regras valem também para o Bash, o Edit e o Write do `claude` CLI quando o Brito roda sobre a sua assinatura.
- `/permissions` lista as regras; `/permissions allow bash(npm test:*)` grava no `.brito/settings.json`.

## Bancos de dados e outros recursos sensíveis

O Brito **não tem drivers de banco e não se conecta a nada sozinho**. Quando precisa mexer em um banco, usa as ferramentas do próprio projeto pelo shell, sob o modo de permissão que você escolheu. Como cada projeto é diferente (um arquivo local, um servidor remoto, um container), declare as partes sensíveis no `BRITO.md` (ou `CLAUDE.md` / `AGENTS.md`), que é lido para o system prompt:

```markdown
## Recursos protegidos
- Banco: arquivo SQLite local `local.db` (nunca commitar, nunca recriar).
  Teste mudanças destrutivas numa cópia: `cp local.db /tmp/teste.db` e aponte `DATABASE_URL`.
  Mudanças de schema: só aditivas, com backup antes (`cp local.db backups/pre-mudanca.db`).
- Postgres de staging: a connection string está em `$STAGING_DATABASE_URL` (papel somente leitura). Nunca toque em produção.
```

- Credenciais nunca pertencem a skills ou notas: o lint as rejeita. Cite o **nome** da variável de ambiente.
- Prefira papéis somente leitura e ambientes que não sejam de produção ao dar acesso a banco para um agente.
- Uma skill proposta que contém comando destrutivo é destacada na revisão, para você decidir se precisa de uma guarda (backup, cópia, confirmação).

## Endpoint compatível com OpenAI (ex.: Qwen no OCI)

> Passo a passo completo (instalação, chave, perfil e como dar acesso ao repositório): [docs/GUIA-QWEN.md](docs/GUIA-QWEN.md).

Além do Claude, o Brito roda com qualquer modelo servido pela API **Chat Completions** da OpenAI (vLLM, OCI Generative AI, LiteLLM, Ollama…) com chamada de ferramentas. Cadastre um perfil em `~/.brito/config.json`:

```json
{
  "providers": {
    "qwen": {
      "type": "openai",
      "label": "Qwen 27B (OCI)",
      "baseURL": "https://inference.generativeai.<região>.oci.oraclecloud.com/openai/v1",
      "model": "<id do modelo; no OCI, o OCID do endpoint dedicado>",
      "apiKeyEnv": "BRITO_QWEN_API_KEY",
      "contextWindow": 262144,
      "vision": false,
      "thinkingToggle": true
    }
  }
}
```

A chave **não** fica no config: ponha na variável de ambiente indicada em `apiKeyEnv`. Depois:

```bash
brito --model qwen            # esta sessão
/model qwen --global          # dentro do REPL: vira o padrão
```

Com um perfil escolhido, **tudo** vai para o endpoint: agente principal, subagentes (o `explore` deixa de usar o Haiku), resumo de contexto e aprendizado de skills; o Brito abre sem `ANTHROPIC_API_KEY` e sem o `claude` CLI. `/reasoning none` desliga o raciocínio do modelo (respostas bem mais rápidas no Qwen). `thinkingToggle: true` só para servidores que aceitam `chat_template_kwargs` (vLLM/Qwen); sem ele o `/reasoning none` não tem efeito, mas nenhum parâmetro estranho é enviado. Imagens só são enviadas com `"vision": true`. Exceção consciente: `BRITO_EXPLORE_MODEL` continua mandando no subagente `explore`; já um `BRITO_LEARN_MODEL` que aponte para um Claude é ignorado enquanto um perfil estiver ativo. Perfil com erro no config não cai no Claude: o Brito avisa e para. `/effort` continua exclusivo do modo `claude` CLI, e um perfil não roda dentro do `claude` CLI (o `/model` avisa para reabrir com `--model`).

### Fallback para o Qwen

Com o Claude como modelo principal (API ou `claude` CLI), o perfil `qwen` é o fallback automático — sempre ele, sem chave nova no config. Se o Claude falha por **limite da assinatura, rate limit, crédito, autenticação, sobrecarga ou rede**, o Brito avisa e refaz o pedido no Qwen com a conversa até ali (as tools que já rodaram ficam no histórico, para não serem repetidas). No modo `claude` CLI o motor inteiro troca para o loop próprio do Brito.

- A troca acontece uma vez por sessão e não volta sozinha: `/model <claude>` volta ao Claude (e o fallback pode disparar de novo depois).
- Não troca por Ctrl+C nem por erro de conteúdo (requisição inválida, `max_tokens`, tool quebrada).
- Sem `ANTHROPIC_API_KEY` e sem o `claude` CLI, o Brito já abre no Qwen, com aviso. Sem o fallback pronto, o erro de sempre inclui o motivo (ex.: falta `BRITO_QWEN_API_KEY`). Perfil `qwen` inválido continua sendo erro, nunca fallback silencioso.
- `/fallback` mostra o estado. No app de desktop, envie `/fallback` como mensagem; a barra de status mostra o Qwen quando o fallback está ativo.

```
/fallback
  principal  claude-opus-5-5  (claude CLI · assinatura)
  fallback   Qwen 27B (OCI)  qwen · ~/.brito/config.json  ✓ pronto
  estado     inativo — troca automática se o Claude falhar por limite, crédito, auth ou sobrecarga
```

### Modo orquestrador: o Claude planeja, o Qwen implementa

`/orquestrar on` mantém o Claude como modelo principal, mas passa a implementação para um perfil de endpoint (`qwen` por padrão). O Claude grava a spec e a lista de tasks em `spec/<feature>/spec.md` e `spec/<feature>/tasks.md` (tool `spec_save`), espera sua aprovação e só então manda uma task por vez para a tool `implement`, marcando no `tasks.md` as que passaram na revisão. Ele perde as tools de edição (`write_file`/`edit_file`, ou `Edit`/`Write`/`MultiEdit`/`NotebookEdit` no modo `claude` CLI): a única escrita dele é a `spec_save`, que só grava esses dois arquivos. Fica com a leitura, o grafo e o `bash` para conferir o trabalho.

- O implementador roda em contexto isolado (não vê a conversa), com o grafo dos símbolos passados em `focus`. As edições e comandos dele seguem o modo de permissão e, no modo `claude` CLI, são aprovados no terminal como os do Claude.
- Quando ele termina, a própria tool anexa `git status --short`, `git diff --stat` e a saída do comando `verify` da task: o Claude julga pelo que mudou no disco, não pelo relato do implementador.
- `/orquestrar` mostra o estado; `/orquestrar off` desliga; `/orquestrar modelo <perfil>` escolhe outro perfil implementador (também `BRITO_IMPL_MODEL` ou `implModel` no config). Os dois combinam: `/orquestrar on modelo qwen`. Com `--global`, o que foi pedido fica salvo no config: `/orquestrar on --global` liga o modo sempre que o Brito abrir (`orchestrator: true`), e `/orquestrar off --global` desfaz. A barra de status mostra `⚙ →qwen` enquanto o modo está ligado. No app de desktop, use o seletor "Implementa".
- Só liga com o perfil válido, a chave no ambiente e um modelo principal diferente do implementador. Se o principal virar o Qwen (fallback ou `/model qwen`), o modo desliga com aviso.

## Configuração

`BRITO_MODEL`, `BRITO_EFFORT`, `BRITO_EXPLORE_MODEL`, `BRITO_LEARN_MODEL`, `BRITO_HOME` (onde ficam skills globais e histórico), `BRITO_CONFIG`, `BRITO_COLOR`, `BRITO_BANNER` (`compact` ou `full`; padrão: tela cheia em janelas de 95+ colunas e 28+ linhas), `BRITO_INDEX_IGNORED`, `BRITO_SKILL_MIN_TOOLS` (tamanho mínimo do turno para disparar a reflexão quando nada mais dispara), `BRITO_SKILLS` (`auto` padrão, `ask`, `off`), `BRITO_SHELL` (shell da tool `bash`; no Windows usa o Git Bash se instalado).

Os dados do projeto ficam em `.brito/` (grafo, skills do projeto, agentes) e os globais em `~/.brito`. O grafo, a memória e as skills ficam na sua máquina; como em qualquer agente de código, o código que o modelo lê é enviado ao provedor de modelo que você configurou.

## Limitações

- Software em fase inicial (v0.5.0), um mantenedor.
- O app de desktop é jovem: uma janela só (sem abas ainda) e sem anexo de imagem (arraste arquivos para referenciá-los com `@caminho`). Conversas do modo API feitas antes desta versão não são retomadas ao reabrir o app (as novas são, a partir de `.brito/sessions`).
- **A interface e o idioma padrão do agente são português do Brasil.** Traduzi-los é uma contribuição bem-vinda.
- O aprendizado de skills é heurístico: ele propõe, você decide. Espere rejeitar algumas propostas.

## Desenvolvimento

```bash
git clone https://github.com/wilsonbrito/brito && cd brito
npm install
npm run dev          # roda via tsx
npm run typecheck
npm test             # 190+ testes, incluindo um servidor MCP real e um REPL real
```

| Caminho | O quê |
|---|---|
| `src/graph/` | indexador (tree-sitter), suporte a `.svelte/.vue/.astro`, aliases de import, store Ladybug (Kùzu) |
| `src/skills/` | store, lint, reflexão, journal, consolidação |
| `src/agent/` | loop do agente, prompts, subagentes, backend da CLI `claude` |
| `src/tools/` | tools de grafo, memória, skills, arquivos e shell |
| `src/mcp/` | servidor MCP |
| `src/repl.ts`, `src/ui/` | interface de terminal |
| `src/desktop/` | `brito gui-serve`: o backend com que a janela do desktop conversa (JSON por stdio) |
| `desktop/` | janela Electron e empacotamento (`package.mjs`); `npm run bundle` gera o backend em arquivo único que ela usa |

## Licença

[PolyForm Noncommercial 1.0.0](LICENSE): uso, estudo e modificação livres para qualquer fim não comercial (uso pessoal, pesquisa, educação, hobby, ONGs). Uso comercial não é permitido. É código disponível (source-available), não open source pela definição da OSI. Precisa de licença comercial? Abra uma issue.
