# PubSystem — Relatório operacional contínuo

**Documento único de memória de agentes (issue #493).** Atualizar **este mesmo arquivo** a cada fechamento de sessão. O resumo atual é a referência de trabalho; o histórico abaixo é append-only. A evidência real permanece em `docs/sessions` e nos SHAs; não confundir declaração com certificação.

- Política de carregamento: [AGENTS.md](../../AGENTS.md).
- Constituição existente: [/.agents/README.md](../../.agents/README.md), [/.agents/core/Agents.md](../../.agents/core/Agents.md).
- Resumo executivo: [STATUS_PROJETO.md](./STATUS_PROJETO.md).
- Backlog: [#493](https://github.com/Hopereira/pub-system/issues/493) e issues relacionadas.
- **Atenção:** esta cópia foi criada em uma branch documental baseada na `main` remota. Relatórios e commits **locais** de RC1/RC2 relatados pelo operador não estão incorporados automaticamente a esta branch.

## ESTADO CONSOLIDADO — referência inicial 2026-11-21

### Ambientes e fonte de cada informação

| Camada | Estado conhecido | Tipo de evidência | Limitação |
| --- | --- | --- | --- |
| Produção PubSystem | Serviço publicado e em operação; funcionalidades normais aparentemente sem erros percebidos | Relato do operador; artefatos Vercel verificados separadamente | Não equivale a smoke integral nem identifica automaticamente o SHA do backend ativo |
| `origin/main` | `926e83bc07f70c5d4ea10ef999d808cb1dcd9773` | Branch remota consultada | Não pressupor que seja o código atualmente implantado |
| RC1 local | Código `af366df9`; HEAD final `75a6cf516027e080c45c894d0865289d8177d277` | Relatório informado pelo operador | Não foi enviada/mergeada/deployada conforme relato |
| RC2 local | HEAD `377554ee06961f8f3887cae1b3bc76b2554a4db3`; `RC2_PARTIAL / NO_GO` | Relatório informado pelo operador | Worktree local não acessada por este commit remoto |
| PRs existentes | #467, #477, #487, #490, #491, #492 | GitHub consultado | Reconciliar patches e aprovações por diff e CI exato |

### Evidências técnicas informadas

- **RC1**: backend 10 suítes/110 testes; frontend 9 suítes/96 testes; jornada API real 32/32 com CAIXA, GARÇOM, COZINHEIRO, ADMIN e GERENTE, incluindo pelo menos uma negação cross-tenant; PostgreSQL, Redis, BullMQ e readiness locais `PASS`. Resultados do relatório local; não significam certificação integral em produção.
- **RC2**: 14 cenários estáticos de fencing `PASS`, Redis sintético PING/SET/GET e restart `PASS`, backup/restore PostgreSQL sintético comparando 59 tabelas `PASS`, `git diff --check` `PASS`. Builds, typecheck, Jest ampliado, testes Chromium/Nest readiness/BullMQ novos e isolamento com dois tenants **NOT_RUN/BLOCKED**, não `PASS`.
- **Mapa do repositório remoto**: 7 personas autenticadas (8 valores de cargo incluindo alias legado `COZINHA`), 4 personas públicas documentadas e possibilidade de separar cliente de evento; 33 diretórios em `backend/src/modulos`, 32 importados diretamente por `AppModule`, 11 módulos transversais internos. Essas contagens precisam ser verificadas na RC2.
- **Tenant recovery**: main tem contrato/registry e captura local parcial; exportação JSON não é restauração seletiva. Restore geral sintético de 59 tabelas não certifica recuperação integral de um tenant sem afetar outros.

### Riscos P0 e dependências

| Issue | Risco / resultado pendente | Situação inicial |
| --- | --- | --- |
| [#493](https://github.com/Hopereira/pub-system/issues/493) | Memória de agentes integrada, testada e adotada | Em implementação na branch documental, ainda sem merge |
| [#494](https://github.com/Hopereira/pub-system/issues/494) | Grafo completo de impacto entre personas, módulos, dados, eventos e estados | Não comprovado na RC2 |
| [#495](https://github.com/Hopereira/pub-system/issues/495) | Ausência de vazamento entre dois tenants válidos em todas as superfícies | Teste E2E integrado não concluiu |
| [#496](https://github.com/Hopereira/pub-system/issues/496) | Restore seletivo do Tenant A sem alteração do Tenant B | Não certificado |
| [#497](https://github.com/Hopereira/pub-system/issues/497) | Recuperação geral incluindo integridade/arquivos e runbook | Testes sintéticos parciais; evidência histórica adicional requer revalidação |
| [#498](https://github.com/Hopereira/pub-system/issues/498) | BFF sem JWT exposto ao JavaScript, preservando contrato de sessões | Pendente; conflito com `sessionStorage` histórico |
| [#499](https://github.com/Hopereira/pub-system/issues/499) | Fencing runtime/rollback de backend pré-sid e WS | Apenas provas estáticas/CLI recentes |
| [#500](https://github.com/Hopereira/pub-system/issues/500) | Regressão multi-persona ponta a ponta, concorrência e caixa | Pendente |
| [#501](https://github.com/Hopereira/pub-system/issues/501) | Integração incremental por PR + CI/ambiente de homologação | RC2 não integrada |

**Incidente externo:** credencial MCP previamente exposta requer revogação/rotação confirmada pelo proprietário. Não utilizar nem registrar o valor. **Operação:** não mutar produção ou rodar comandos destrutivos; sem merge/deploy sem aprovação específica.

### Decisões vigentes e plano

1. **Preservar produção já em uso**, identificar SHAs/digests reais e gatilhos de publicação (read-only); não confundir `main` com runtime.
2. **Documentar a memória primeiro (#493)** com PR documental; nenhuma alteração funcional, operacional ou de CI como efeito incidental.
3. **Consolidar RC1/RC2 por patches pequenos (#501)**, não integrar toda a candidata de uma vez; medir impacto via #494 antes de alterar fluxos.
4. **Gate de segurança**: tenant isolation #495, restore tenant #496, Auth #498 e fencing #499 precisam de provas adequadas antes de promover mudanças que os afetem.
5. **Conservador com prova**: FAIL, BLOCKED e NOT_RUN são diferentes de PASS. O teste de dois tenants da RC2 **não foi aprovado**.
6. **Single-writer**: coordenador atualiza este arquivo ao fechamento; subagentes entregam evidência isolada. Use `scripts/agent_memory.py` para consolidar e validar; SHA da sessão deve se referir ao código efetivo examinado.

## ÚLTIMO FECHAMENTO AUTOMATIZADO
<!-- AUTO-SNAPSHOT-START -->
- **Sessão:** GOV-493-PRESERVATION-SCRIPT-FINAL-VERIFY-2026-11-21
- **Estado:** utilitário no GitHub testado sintaticamente; **backup do PC ainda NOT_RUN**.
- **SHA validado:** `eea916af17887d5de4e3e0ee139889b724e30d4f`; CI `44925171615` PASS (6 testes da memória + parse PowerShell).
- **PR draft:** https://github.com/Hopereira/pub-system/pull/502; issue #501 contém GATE ZERO obrigatório.
- **Bloqueio:** não executar merge/deploy/rebase destrutivo antes do snapshot local verificado.
- **Próxima ação:** execução de script no Windows e inventário/preservação dos commits RC1/RC2.
<!-- AUTO-SNAPSHOT-END -->

## HISTÓRICO DE SESSÕES — não remover registros

### BOOTSTRAP-2026-11-21-ISSUE-493

- **Data:** 2026-11-21 (referência documental; ver commit Git para horário).
- **Objetivo:** estabelecer memória central e rastreabilidade para agentes/issue #493.
- **Base:** `main` remota `926e83bc07f70c5d4ea10ef999d808cb1dcd9773`.
- **Alterações pretendidas neste branch:** bootstrap `AGENTS.md`, relatório contínuo, helper de start/closeout/check, testes e índice documental.
- **Evidências:** consulta à main e às issues GitHub; relatos do operador sobre RC1 e RC2.
- **Testes do código operacional:** `NOT_RUN` (este bootstrap não certifica código de negócio).
- **Produção:** não alterada nesta operação.
- **Situação:** issue #493 aberta até teste de persistência, adoção e integração do PR.

### GOV-493-IMPLEMENTATION-2026-11-21

- **Objetivo:** implementar diretamente a memória compartilhada persistente e sua validação via PR #502.
- **Branch:** `docs/agent-shared-memory-493`; base remota `926e83bc07f70c5d4ea10ef999d808cb1dcd9773`; código testado `b59281bb5e55efeef103daf9b8c9073900e81011`.
- **Arquivos:** `AGENTS.md`, `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md`, `scripts/agent_memory.py`, `scripts/tests/test_agent_memory.py`, `.agents/templates/agent-memory-closeout.example.json`, `.github/workflows/agent-memory-check.yml` e referências em documentação existente.
- **Resultado:** PR draft publicado; memória materializada no Git; sem merge ou deploy.
- **PASS:** CI específico no GitHub Actions, run `44924565694`, lint de sintaxe Python, `agent_memory.py check` e 6 testes unitários (fechamento, histórico, duplicidade, sanitização, bloqueio de concorrência, NOT_RUN).
- **NOT_RUN:** teste de adoção em nova sessão Codex real com dois subagentes e sincronização segura com a worktree RC2 local; não inferir que o mecanismo já está disponível naquela worktree.
- **Riscos:** GitHub PR/merge pode disparar integrações externas; confirmar proteção antes do merge. O helper não sincroniza automaticamente worktrees nem cria commits/atualiza issues sozinho.
- **Issue:** #493 permanece ABERTA até revisão e adoção; backlog #494–#501 permanece independente.
- **Próximo passo:** revisar o PR #502, executar teste com coordenador e dois subagentes, avaliar gates de CI, depois integrar sob aprovação sem deploy.

### GOV-493-LOCAL-PRESERVATION-PROTOCOL-2026-11-21

- **Objetivo:** prevenir perda de worktrees e código AUTH/RC1/RC2 exclusivo do PC antes de integração incremental.
- **Código remoto produzido:** `scripts/preserve_local_worktrees.ps1`, `docs/operations/local-worktree-preservation.md`; issue #501 atualizada com gate de preservação.
- **GitHub:** PR draft #502, commit da versão testada `3fc40f7755d5ea3864b63bfd4fc305d2d9af9295`.
- **PASS:** GitHub Actions run `44925062890` verificou Python, marcadores da memória, 6 testes e sintaxe PowerShell (parse somente).
- **NOT_RUN:** execução de cópia no Windows, `git bundle` local, verificação dos arquivos e commits RC1/RC2 na máquina do operador e publicação de branches de preservação.
- **Decisão:** não iniciar reset, clean, worktree prune, exclusão, rebases destrutivos ou integração até cópia validada; proteção contra divulgação de snapshots com .env, credenciais e PII.
- **Produção:** não alterada; `main` não recebeu merge.
- **Próximo passo:** operador ou Codex local executa backup em unidade segura, verifica manifesto e hashes; após isso reconcilia históricos e prepara PRs pequenos.

### GOV-493-PRESERVATION-SCRIPT-FINAL-VERIFY-2026-11-21

- **Objetivo:** concluir a preparação do utilitário de backup local para RC1/RC2 sem acessar o computador do operador.
- **SHA testado:** `eea916af17887d5de4e3e0ee139889b724e30d4f` (branch `docs/agent-shared-memory-493`).
- **PASS em CI:** run `44925171615`: Python compile, memory check, 6 testes da memória e parse PowerShell, todos PASS.
- **NOT_RUN:** execução de `scripts/preserve_local_worktrees.ps1` no Windows, cópia física de `.worktrees`, `git bundle` local, publicação de branches RC1/RC2 e integração de patches em main.
- **Issues:** #493, #501; PR #502 segue draft, main e produção não alteradas.
- **Próxima ação:** executar snapshot local em volume externo ou pasta protegida, registrar hash e contagem das worktrees sem divulgar arquivos secretos; integrar patches somente após validação do backup.

<!-- APPEND-SESSIONS-BELOW -->
