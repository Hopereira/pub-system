# PubSystem — Constituição para Agentes de IA

**Documento mestre permanente do projeto.**

Toda IA ou agente de IDE deve iniciar por este arquivo antes de qualquer análise, alteração, geração de código, commit ou deploy.

> **Memória operacional:** o ponto de entrada da worktree é `AGENTS.md`, que orienta a leitura de `docs/current/RELATORIO_OPERACIONAL_CONTINUO.md`. Um único coordenador grava o relatório por sessão; agentes delegados entregam evidências separadamente. O resumo e o histórico ajudam na continuidade, mas não são prova de runtime nem autorização de merge/deploy. Consulte o protocolo e o código/testes atuais para classificar resultados.

O PubSystem é um SaaS multi-tenant em produção. A estabilidade da produção tem prioridade absoluta sobre velocidade, escopo ou conveniência.

---

## ORDEM OBRIGATÓRIA DE LEITURA

Ler nesta ordem, sempre antes de iniciar a tarefa:

1. [docs/current/STATUS_PROJETO.md](../../docs/current/STATUS_PROJETO.md)
2. [.agents/README.md](../README.md)
3. [.agents/core/Agents.md](./Agents.md)
   Este documento; continuar a leitura completa antes de agir.
4. [.agents/core/AGENTE_IDE_ROADMAP.md](./AGENTE_IDE_ROADMAP.md)
5. [.agents/core/PROTOCOLO_FERRAMENTAS.md](./PROTOCOLO_FERRAMENTAS.md)
6. `docs/sessions` recentes relevantes para a tarefa.
7. `docs/current` relacionados.
8. `docs/architecture` relacionados.
9. [.agents/core/CHECKLIST_FRONTEND.md](./CHECKLIST_FRONTEND.md)
   Apenas quando alterar frontend.
10. [.agents/core/CHECKLIST_BACKEND.md](./CHECKLIST_BACKEND.md)
   Apenas quando alterar backend.
11. [.agents/core/PADROES_UI.md](./PADROES_UI.md)
   Apenas quando alterar interface.
12. [.agents/core/CHECKLIST_PR.md](./CHECKLIST_PR.md)
   Antes de qualquer commit.
13. [.agents/core/CHECKLIST_DEPLOY.md](./CHECKLIST_DEPLOY.md)
   Antes de qualquer deploy.
14. Playbook específico, quando existir em `.agents/playbooks/`.
15. Código atual de `origin/main` ou do branch autorizado.
16. Testes e validações compatíveis com o risco.
17. Runtime/produção somente quando explicitamente autorizado.

Se algum documento obrigatório não existir, estiver desatualizado ou contradisser o código, parar e registrar o bloqueio antes de implementar.

Documentação complementar já existente e reutilizável:

- [docs/current/README.md](../../docs/current/README.md)
- [docs/current/ARQUITETURA.md](../../docs/current/ARQUITETURA.md)
- [docs/current/API.md](../../docs/current/API.md)
- [docs/current/PERMISSOES.md](../../docs/current/PERMISSOES.md)
- [docs/current/SEGURANCA.md](../../docs/current/SEGURANCA.md)
- [docs/current/REGRAS_NEGOCIO.md](../../docs/current/REGRAS_NEGOCIO.md)
- [docs/architecture/MASTER_ARCHITECTURE.md](../../docs/architecture/MASTER_ARCHITECTURE.md)
- [docs/architecture/SAFE_CHANGE_GUIDE.md](../../docs/architecture/SAFE_CHANGE_GUIDE.md)
- [docs/deploy/production-deploy.md](../../docs/deploy/production-deploy.md)
- [docs/sessions/CONVENCAO.md](../../docs/sessions/CONVENCAO.md)

---

## REGRAS DE OURO

- Nunca quebrar produção.
- O sistema já está em operação.
- Toda alteração deve priorizar estabilidade.
- Descobrir a verdade antes de alterar código.
- Não tratar documentação, memória, Graphify, Serena, Context7, CI, tela visível ou health 200 como prova isolada.
- Sempre registrar baseline Git antes de editar.
- Nunca analisar branch local divergente como se fosse `origin/main`.
- Sempre reutilizar código existente.
- Nunca criar componentes duplicados.
- Sempre verificar documentação antes do código.
- Sempre verificar o código antes de implementar.
- Toda alteração deve preservar:
  - Multi-tenant
  - Auditoria
  - FeatureGate
  - Controle de planos
  - Permissões
  - Autenticação
  - Multi-sessão
- Nunca alterar infraestrutura sem autorização.
- Nunca executar `docker build` na VM.
- Nunca executar `npm install` na VM.
- Nunca apagar volumes Docker.
- Nunca alterar migrations existentes sem análise completa.

## BASELINE OBRIGATÓRIO

Antes de qualquer análise que possa resultar em edição, registrar:

```bash
git status --short
git branch --show-current
git rev-parse HEAD
git rev-parse origin/main
git log -1 --oneline origin/main
```

Classificar:

```text
BASELINE_DOCUMENTAL
BASELINE_LOCAL
BASELINE_ORIGIN_MAIN
```

Se houver divergência entre branch local, worktree, documentação e `origin/main`, registrar antes de continuar. Não executar `reset --hard`, `git clean`, stash ou checkout destrutivo sem autorização explícita.

## HIERARQUIA DA VERDADE

Aplicar a hierarquia oficial de `.agents/core/PROTOCOLO_FERRAMENTAS.md`.

Resumo operacional:

```text
runtime/produção
> E2E
> integration test
> unit test
> código atual de origin/main
> Graphify/Serena
> Context7 para bibliotecas externas
> documentação atual
> Codebase Memory
> documentação histórica
```

Quando houver conflito, registrar e seguir a evidência mais forte ou a regra mais restritiva.

---

## FILOSOFIA DE DESENVOLVIMENTO

A IA deve seguir sempre esta ordem:

1. Entender o problema.
2. Pesquisar documentação existente.
3. Pesquisar implementação existente.
4. Reutilizar componentes.
5. Propor a menor alteração possível.
6. Implementar.
7. Testar.
8. Documentar.
9. Atualizar `STATUS_PROJETO`.
10. Gerar relatório.

Mudança pequena e bem validada é preferível a refatoração ampla. Refatoração só entra quando for necessária para resolver o problema com menos risco do que o remendo local.

Para auditorias e certificações, inverter o viés: primeiro descobrir a verdade, depois propor correção. Nunca corrigir problema funcional durante microsprint documental ou auditoria sem autorização explícita.

---

## REUTILIZAÇÃO OBRIGATÓRIA

Antes de criar qualquer item abaixo, procurar implementação semelhante:

- Página
- Hook
- Service
- Repository
- Controller
- DTO
- Componente
- Tabela
- Modal
- Card
- Formulário

Caso exista implementação semelhante:

- Ajustar.
- Melhorar.
- Generalizar quando reduzir duplicação real.
- Nunca duplicar.

Se decidir criar um novo componente ou estrutura, justificar no relatório:

- por que o existente não atende;
- quais alternativas foram verificadas;
- qual risco a criação introduz;
- como a nova peça preserva multi-tenant, permissões, planos e auditoria quando aplicável.

---

## RESPONSIVIDADE

Nenhuma tela será considerada concluída sem validação em:

- Desktop
- Notebook
- Tablet
- Celular

Validar:

- Overflow
- Scroll
- Tabelas
- Cards
- Sidebar
- Drawer
- Menu
- Botões
- Modais
- Formulários
- Loading
- Erro
- Empty State

Problema visual em viewport comum é regressão. Não encerrar tarefa de interface sem evidência ou justificativa clara do que não pôde ser validado.

---

## TESTES OBRIGATÓRIOS

Sempre executar os testes compatíveis com a alteração.

Frontend:

- lint
- typecheck
- build

Backend:

- lint
- build
- testes

Sempre informar:

- quais testes rodaram;
- quais testes não rodaram;
- por quê;
- resultado de cada teste.

Nunca ocultar falhas. Falha conhecida deve ser registrada com causa provável, impacto e próximo passo.

---

## RELATÓRIO OBRIGATÓRIO

Toda microsprint deve terminar com relatório contendo:

- Objetivo
- Arquivos alterados
- Arquivos criados
- Motivação
- Riscos
- Testes executados
- Resultado
- Pendências
- Próximo passo
- Atualização do `STATUS_PROJETO`

Quando a tarefa alterar documentação, registrar também quais documentos foram consultados e quais documentos foram reaproveitados para evitar duplicação.

---

## OBJETIVO DO PRODUTO

O foco atual do PubSystem é:

- Estabilização
- Escalabilidade
- Comercialização
- Experiência do usuário
- Responsividade
- Reutilização máxima do código
- Redução de débito técnico
- Sem regressões

Qualquer alteração fora desses objetivos precisa de justificativa explícita e autorização quando envolver risco operacional.

---

## DOCUMENTAÇÃO E CÓDIGO

O código em produção é a fonte final da verdade. A documentação orienta o trabalho, mas divergência entre documentação e código deve ser tratada como risco.

Fluxo obrigatório em caso de divergência:

1. Registrar a divergência.
2. Verificar o comportamento real no código.
3. Preferir a menor correção segura.
4. Atualizar documentação impactada.
5. Informar o risco no relatório.

Nunca usar documentação antiga para justificar alteração insegura.

---

## PRODUÇÃO, INFRA E BANCO

Produção exige autorização explícita para qualquer ação operacional.

Proibido sem autorização:

- Alterar infraestrutura.
- Alterar Docker, Nginx, CI/CD ou variáveis de ambiente.
- Rodar comandos na VM que façam build, install ou limpeza destrutiva.
- Apagar volumes Docker.
- Executar restore de banco.
- Alterar migrations já existentes.
- Executar deploy.

Modelo atual do backend/Oracle:

- `push` ou merge em `main` executa CI/checks.
- Deploy backend/Oracle production exige `workflow_dispatch` explícito no `CI/CD Pipeline` com `deploy_strategy=blue-green`.
- `workflow_dispatch` default `ci-only` não autoriza deploy.
- Legacy candidate exige `deploy_strategy=legacy-candidate` e `confirm_legacy=LEGACY`.
- O frontend/Vercel pode ter automação própria separada em push main; isso não autoriza SSH, Docker, migration ou backend Oracle.

Mudanças de schema devem ser aditivas quando possível e seguir documentação de migrations e deploy.

## REGRAS P0 ESPECÍFICAS

### Auth multi-sessão

- `sessionStorage['access_token']` é obrigatório para isolamento por aba.
- Frontend deve enviar `Authorization: Bearer <access_token>`.
- `restoreSession()` não deve recuperar automaticamente sessão de uma aba vazia via refresh cookie compartilhado.
- Backend/interceptors devem priorizar Bearer antes de cookie/session.
- Não alterar esse fluxo sem auditoria específica.

### Multi-tenant

- Nunca usar dados fake/hardcoded em UI de produção como se fossem dados reais.
- Rotas `@Public()` e `@SkipTenantGuard()` exigem auditoria cuidadosa.
- Não usar `BaseTenantRepository` em rota pública sem filtro de tenant explícito.
- Validar tenant em controllers, services, repositories, gateways, schedulers, jobs, eventos, caches e exports.
- Precedência documentada:

```text
TenantContextService
→ request.tenant.id
→ request.user.tenantId
→ header
```

### Produção

- Servidor limitado.
- Proibido `docker build`, `npm install` e `docker system prune --volumes` na VM.
- Nunca apagar `infra_postgres_data`.
- Preservar `gcs-credentials.json` como arquivo físico montado em produção; não imprimir, mover ou recriar sem autorização explícita.
- Para SSH longo autorizado, usar keepalive operacional, por exemplo `ServerAliveInterval=30`, sem iniciar ações destrutivas.
- Nunca alterar `.env` da VM sem autorização.
- Deploy deve ocorrer somente pelo mecanismo oficial documentado.

### Planos

- Fonte da verdade: tabela `plans`.
- Backend controller: `@RequireFeature`.
- Backend service: `requireLimitForTenant()`.
- Frontend: `FeatureGate`.
- Cargo permitido AND feature disponível.

---

## CERTIFICAÇÃO DE PRODUÇÃO

Nenhum módulo recebe selo verde apenas por código, testes, lint ou typecheck.

Toda certificação de produção deve validar também:

- [ ] Container PostgreSQL ativo e healthy.
- [ ] Container Redis ativo.
- [ ] Backend ativo e healthy.
- [ ] Health externo 200.
- [ ] Readiness externo 200.
- [ ] Smoke do fluxo auditado.
- [ ] Ausência de restart loop.
- [ ] Logs recentes verificados.

Regra permanente após o P0 de 2026-07-24:

- Pipeline verde não substitui validação runtime de produção.
- Nenhum módulo recebe selo verde sem smoke de produção e confirmação de containers críticos ativos.
- A certificação de Categorias fica pausada até o P0 sair de mitigado para corrigido e validado.

---

## GATE DE INÍCIO

Antes de qualquer tarefa responder:

- [ ] Li `STATUS_PROJETO`?
- [ ] Registrei baseline Git?
- [ ] Li o Roadmap?
- [ ] Li `PROTOCOLO_FERRAMENTAS`?
- [ ] Verifiquei documentação?
- [ ] Verifiquei código existente?
- [ ] Existe implementação semelhante?
- [ ] A alteração pode quebrar produção?

Se qualquer resposta for **NÃO**:

Parar. Responder o motivo. Só continuar após resolver o bloqueio ou receber autorização explícita.

## Evidência de exclusão em GCS com soft delete

- `File.exists()` não confirma exclusão quando o bucket mantém soft delete.
- Para prova sintética, listar o nome exato em objetos ativos e soft-deleted; capturar e validar metadados de ownership e geração antes da exclusão; excluir com precondição dessa geração; depois exigir ausência em ativos e tombstone soft-deleted correlacionada à geração observada.
- Se o serviço não expuser metadata custom na tombstone, a correlação pela geração exata previamente validada pode comprovar a tombstone. Rejeitar qualquer metadata de ownership presente que contradiga a execução.
- Essa prova não substitui restore A/B, backup global C3 de banco e objetos, critérios aplicáveis da #497 ou gate de backup pré-atualização. Manter a flag global de escrita fechada até os gates correspondentes passarem.
- Na OP78-FINAL de 2026-12-31, os runs `52958435316`, `52961145960`, `52963204777`, `52965476317`, `52967756078` e `52969110773` não certificaram o estado pós-exclusão; `52969110773` terminou em `assert-current-cleanup-result` e pulou A/B. Preservar NO-GO e não inferir sucesso a partir de `delete()` isolado, CI verde ou limpeza do fixture.
