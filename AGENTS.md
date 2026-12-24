# PubSystem — entrada obrigatória de agentes

> **READ_MEMORY_FIRST — Política de sessão do projeto.** Este arquivo é o ponto de entrada para Codex, agentes delegados e qualquer automação que opere neste checkout. O PubSystem já opera em produção. O objetivo desta política é continuidade, rastreabilidade e proteção da operação.
> **Issue mestre:** https://github.com/Hopereira/pub-system/issues/493

## 0. Antes de interpretar e executar tarefas

Ao carregar esta worktree, **antes de analisar, planejar, delegar, editar, testar ou usar ferramentas que modifiquem o projeto**, siga a ordem:

1. `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` — ler resumo vigente e último fechamento.
2. `docs/current/STATUS_PROJETO.md` — contexto executivo, não prova.
3. `.agents/README.md` e `.agents/core/Agents.md` — constituição existente.
4. `.agents/core/AGENTE_IDE_ROADMAP.md` e `.agents/core/PROTOCOLO_FERRAMENTAS.md`.
5. GitHub issue do trabalho + PRs relacionados + últimos `docs/sessions` da área.
6. Documentação de segurança, permissões, domínio, checklist e playbook pertinentes.

Execute `python scripts/agent_memory.py start` para **imprimir o baseline Git e validar os documentos**. O comando não substitui a leitura. Se a ferramenta Python não estiver disponível, faça a leitura e a verificação Git manualmente e registre a limitação.

**Registre antes de editar:** `git status --short`, `git branch --show-current`, `git rev-parse HEAD`, `git rev-parse origin/main` (se houver). Identifique o ambiente e classifique `BASELINE_LOCAL`, `BASELINE_ORIGIN_MAIN` ou `BASELINE_DOCUMENTAL`. Se a memória remota ainda não estiver sincronizada nesta worktree, não finja que leu a versão nova: sincronize de forma segura ou registre BLOCKED. Jamais use reset/clean/stash destrutivo para isso.

**Precedência:** documentação é memória, não verdade operacional. Código na revisão correta, testes efetivamente executados e runtime autorizado têm autoridade conforme `.agents/core/PROTOCOLO_FERRAMENTAS.md`. Dúvidas ou conflitos entre a memória e a constituição devem ser registrados; não invente aprovação nem elimine regras de segurança.

## 1. Fonte compartilhada e responsabilidades

- **Estado vivo + histórico:** `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md`. É **sempre o mesmo arquivo**, versionado no Git, com seção de estado atual e histórico append-only. Não criar `RELATORIO_OPERACIONAL_CONTINUO_002.md` ou outro sucessor.
- **Visão executiva:** `docs/current/STATUS_PROJETO.md`. Mantê-la coerente e referenciar memória/evidências; não copiar relatórios enormes.
- **Evidência técnica:** `docs/sessions/YYYY-MM-DD/*`, relatórios, hashes, scripts de teste, CI e PRs. Não reescrever evidências históricas.
- **Backlog e decisões:** issues GitHub, começando pela #493 e #494–#501. A issue não é prova de que a alteração foi implementada.
- **Ferramentas auxiliares:** Graphify, Serena, Codebase Memory e Context7 complementam o código, não substituem provas de runtime.

Um **único coordenador é o escritor** do relatório canônico para a sessão. Subagentes recebem a mesma cópia da memória e entregam resumos próprios em caminhos separados; **não editam o relatório compartilhado**. Antes de consolidar, o coordenador reconfirma HEAD e relatório mais recente e resolve alterações concorrentes. O helper de closeout possui lock de escrita; lock não concede permissão nem elimina conflitos entre branches.

## 2. Fechamento obrigatório de TODA sessão

Mesmo quando a tarefa termina em FAIL ou BLOCKED, o coordenador deve:

1. Reunir resultados dos agentes e confrontar com o commit e ambiente reais.
2. Registrar objetivo, ações efetivas, paths, decisões, issues, PRs, evidências, testes `PASS/FAIL/BLOCKED/NOT_RUN`, impactos em personas/módulos/tenants, riscos, bloqueadores e próxima ação.
3. Atualizar `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md` com o mesmo `session_id` único. Use `python scripts/agent_memory.py closeout --input <arquivo-json-sanitizado>`; nunca cole segredos na linha de comando. O helper atualiza o último fechamento e acrescenta uma entrada histórica.
4. Atualizar `STATUS_PROJETO.md` **quando o estado executivo mudar**, com link para a memória e sem reescrever história; sincronizar as issues correspondentes quando autorizado. Se GitHub indisponível, registrar `SYNC_PENDING`.
5. Validar `python scripts/agent_memory.py check`; revisar `git diff --check` e diff de memória; criar commit local/documental somente se autorizado.
6. Finalizar a resposta ao usuário com SHA, issues, alterações, testes reais, FAIL/BLOCKED/NOT_RUN e próximos passos.

**Não encerrar apenas com um novo prompt**. Não classificar como PASS um teste preparado, simulado ou não iniciado. Um novo agente em outra worktree só herda atualizações após sincronizar o commit que contém o relatório.

## 3. Segurança e fluxo comercial

A mudança de um pedido pode afetar garçom, outros garçons, bartender, cozinha, comanda, caixa, gerente, ADMIN, SUPER_ADMIN, cliente, analytics, eventos WebSocket, filas e dados financeiros. Use a matriz de impacto da issue #494 para orientar regressões por persona/módulo/entidade/estado/tenant. Isolamento de tenant, backup/restauração, Auth, financeiro, pagamentos e implantação são P0; **testes unitários ou CI verde sozinhos não certificam produção**.

A constituição existente documenta `sessionStorage` como contrato histórico de sessões independentes por aba. A issue #498 propõe retirar JWT do JavaScript via BFF; **há uma decisão arquitetural pendente**, não uma permissão para quebrar a semântica por aba, nem para tratar JWT exposto como risco resolvido. Não alterar esse contrato sem testes e aprovação adequada.

**Proibido sem autorização operacional específica:** alterar produção, efetuar restore em dados reais, executar merge/deploy, reativar backend legado pré-sid, migrar banco compartilhado, remover volumes ou reutilizar a credencial MCP comprometida. Issues/PRs de documentação não autorizam essas ações.

## 4. Roteiro para as primeiras sessões após instalar esta política

1. Integrar este bootstrap por PR de documentação com revisão, verificando automações de deploy ligadas a `main`.
2. Em cada worktree local/RC2, sincronizar a política **sem perder alterações** e executar `agent_memory.py start`.
3. Testar um fechamento documental com dois subagentes e o coordenador; `closeout` e `check` devem passar, sem segredos.
4. Só então aplicar a mesma política à integração incremental e às issues P0.

Esta política controla o fluxo **quando o agente lê este checkout**. Não pode fazer um agente desconhecido ler arquivos antes de receber o próprio prompt e não sincroniza magicamente worktrees desconectadas.
