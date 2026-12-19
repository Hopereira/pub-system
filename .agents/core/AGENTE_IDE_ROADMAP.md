

## Encerramento operacional — 18/12/2026; retomada 19/12/2026

Baselines previamente comprovadas permanecem: main `73433a65186826448fc8031218da5a6c1022ae4e`; 43 PRs OP41 integrados; 100 unidades lógicas, 100/100 refs e 188/188 blobs recuperados. Não repetir essas verificações sem alteração relevante. #554 permanece OPEN; PR #655 OPEN/DRAFT. O backup D: do escopo selecionado continua íntegro: 2.190 arquivos / 9.595.872.139 bytes, SHA-256 verificado, restore focal 8/8, ACL somente proprietário/SYSTEM, projeto original intacto. Criptografia adicional foi dispensada pelo proprietário.

- `GO_PRESERVACAO_GITHUB=COMPROVADO_NO_ESCOPO_ENUMERADO`; não prova 100% do C:.
- `GO_BACKUP_COMPLEMENTAR=COMPROVADO_NO_ESCOPO_2190`.
- `GO_DESLIGAMENTO=NAO_CONFIRMADO`: PostgreSQL 17 está Running e a ausência de transações não foi verificada; não interromper o serviço nem declarar desligamento seguro.
- `GO_FORMATACAO=NO_GO`: pendem (A) classificação dos 168 nós de diretório fora do manifesto — 111 em `.worktrees`, 57 fora — e (B) confirmar se há dados únicos de laboratório no PostgreSQL. A resposta do proprietário sobre dados únicos é `NÃO SEI`; não há autenticação para consulta agregada nem dump consistente identificado.
- `GO_RELEASE=NO_GO`, independente do gate de formatação.

### Retomada em 19/12/2026

Usar três slots somente para resolver esses dois saldos: Slot 1 classifica os 168 nós pela necessidade de preservação, sem auditoria funcional; Slot 2 consulta documentação/seeds/backups e verifica estado/transações do PostgreSQL, produzindo backup consistente apenas se houver dado único; Slot 3 valida apenas novos materiais preservados. Coordenador atualiza #554 e decide. Não repetir 100 unidades, refs/blobs ou hashes/restores dos 2.190 arquivos já comprovados. Não iniciar microsprint, testes, build, R6, merge ou deploy hoje.

# Roadmap Oficial — PubSystem

## OP41 — preservação complementar pós-backup (#554) — 2026-12-18

Backup residual em D: concluído no diretório novo `D:\PubSystem-Preservacao-OP41-20261218`: 2.190 itens, 9.595.872.139 bytes; hashes verificados item a item, ACL restrita ao proprietário e SYSTEM. O projeto original não foi alterado. O ledger completo e o manifesto permanecem apenas no D:, sem nomes de credenciais ou dados sensíveis publicados.

`GO_FORMATACAO=NO_GO`: o conjunto de 2.182 arquivos é um residual selecionado, não inventário completo do C:; 168 nós de diretório ficaram fora da lista de arquivos. A recuperação remota por arquivo não foi mapeada para esse saldo. Recuperação focal de checkpoints/memória passou. PostgreSQL 17 permanece ativo, transações não verificadas por autenticação indisponível e nenhum dump consistente de laboratório foi produzido. Não copiar volume ativo. Solicitar apenas consulta agregada/backup seguro do proprietário se necessário. A formatação continua a cargo do proprietário; `GO_RELEASE` segue independente.


Documento permanente para orientar qualquer IA ou agente de IDE sobre o estado estratégico do PubSystem.

Este arquivo não substitui a documentação existente. Ele resume prioridades e aponta para as fontes oficiais. Em caso de dúvida, consultar primeiro [.agents/core/Agents.md](./Agents.md), depois a documentação referenciada aqui e, por fim, o código.

---

## OP41 P0 — preservação pré-formatação (#554)

Em 2026-12-18, a issue [#554](https://github.com/Hopereira/pub-system/issues/554) permanece aberta e `GO_FORMATACAO=NO_GO`. O inventário canônico completo do saldo exclusivo de C: não existe, então a reconciliação incremental das branches/worktrees conhecidas não prova completude nem zero trabalho local. Candidate code, harness, labs e evidências sanitizadas foram preservados em PRs isolados; candidatos não certificados permanecem drafts. A decisão de formatação é independente de `GO_RELEASE`; produção, Auth R6 e deploy não fazem parte deste gate.

Fontes operacionais: [STATUS_PROJETO](../../docs/current/STATUS_PROJETO.md), [relatório contínuo](../../docs/current/RELATORIO_OPERACIONAL_CONTINUO.md), [handoff](../../docs/current/RETOMADA_PROXIMA_SESSAO.md), [relatório de fechamento](../../docs/sessions/2026-12-18/operacao-41/FECHAMENTO_PRESERVACAO_PRE_FORMATACAO.md) e issue #554. Os itens D: sem path/hash/tamanho conhecidos devem permanecer pendentes; não substituir sua prova por cópia integral do projeto.

# VISÃO DO PRODUTO

O PubSystem é um SaaS multi-tenant para gestão de restaurantes, bares e operações de atendimento com comandas, pedidos, mesas, caixa, equipe, cardápio, eventos, suporte, planos e painel de plataforma.

Princípios permanentes:

- Multi-Tenant
- Escalabilidade
- Segurança
- Estabilidade
- Comercialização
- Reutilização máxima
- UX moderna
- Responsividade
- Auditoria completa
- Feature Flags
- Controle por planos

Fontes principais:

- [docs/current/ARQUITETURA.md](../../docs/current/ARQUITETURA.md)
- [docs/current/MAPA_DOMINIO_PUBSYSTEM.md](../../docs/current/MAPA_DOMINIO_PUBSYSTEM.md)
- [docs/architecture/MASTER_ARCHITECTURE.md](../../docs/architecture/MASTER_ARCHITECTURE.md)
- [docs/plans/tenant-plan-feature-access.md](../../docs/plans/tenant-plan-feature-access.md)

---

# MISSÃO ATUAL DO PRODUTO

O foco atual é:

1. Consolidar estabilidade.
2. Eliminar débito técnico.
3. Reutilizar código existente.
4. Melhorar experiência do usuário.
5. Preparar comercialização.
6. Escalar clientes sem perder qualidade.

---

# ESTADO ATUAL DO PROJETO

Este roadmap orienta prioridades. Ele não certifica funcionamento. Para cada item, aplicar a hierarquia de evidência definida em `.agents/core/PROTOCOLO_FERRAMENTAS.md`.

## IMPLEMENTADO / BASE EXISTENTE

Os itens abaixo existem no código ou na arquitetura, mas não devem ser tratados automaticamente como `COMPROVADO FUNCIONANDO` em produção. A classificação final depende da hierarquia de evidência.

- [-] Multi-tenant operacional com `TenantGuard`, tenantId e isolamento documentado; deve ser tratado como parcialmente comprovado até auditoria rota a rota, incluindo `@Public`, `@SkipTenantGuard`, WebSocket, jobs, cache e exports.
- [x] Autenticação JWT, refresh token httpOnly e roles principais.
- [x] Matriz de permissões/capabilities auditada.
- [x] FeatureGate por plano no backend e no frontend.
- [x] Controle de planos com tabela `plans`, fallback e gestão Super Admin.
- [x] Módulos operacionais principais: pedidos, comandas, mesas, produtos, ambientes, funcionários, turnos e caixa.
- [x] Jornada pública por QR de comanda.
- [x] WebSocket público protegido por token e rooms tenant-scoped.
- [x] Auditoria e logs operacionais.
- [x] Super Admin para tenants, planos, suporte, incidentes, backups, erros e leads.
- [x] Suporte por tenant e suporte global.
- [x] Incidentes e runbooks operacionais.
- [x] Observabilidade mínima de produção: logs, requestId, Sentry opcional, health, ready, internal status e alertas.
- [x] CI/CD com gates obrigatórios.
- [x] Deploy backend/Oracle blue-green manual explícito via GitHub Actions (`workflow_dispatch` + `deploy_strategy=blue-green`); push/merge em `main` executa CI/checks e deve deixar deploy backend `SKIPPED`.
- [x] Migrations automáticas no deploy e política de não alterar migrations existentes.
- [x] Hardening de segurança Fase 15 aprovado para produção.
- [x] Backup / Restore / DR comprovado no Gate 6: C3 backup canônico, cron automático real, integridade, restore PostgreSQL 17 isolado, restore interno, auditabilidade, monitor e lifecycle do incidente.
- [-] Páginas jurídicas básicas e estrutura inicial LGPD; LGPD operacional completa segue não comprovada sem certificação de aceite, reaceite, cookies, auditoria, exportação e anonimização/exclusão.
- [x] Leads comerciais e onboarding documentados.

Fontes:

- [docs/current/CAPABILITIES.md](../../docs/current/CAPABILITIES.md)
- [docs/current/SEGURANCA.md](../../docs/current/SEGURANCA.md)
- [docs/deploy/production-deploy.md](../../docs/deploy/production-deploy.md)
- [docs/observability/production-observability.md](../../docs/observability/production-observability.md)
- [docs/security/fase15-final-review.md](../../docs/security/fase15-final-review.md)
- [docs/business/commercial-leads-onboarding.md](../../docs/business/commercial-leads-onboarding.md)

## PARCIAL

- [-] Billing e cobrança: planos e entidades existem, mas cobrança real automática deve permanecer `NÃO COMPROVADO` até certificação sandbox e homologação controlada.
- [-] Observabilidade: base implementada, mas sem stack centralizada tipo ELK/Grafana e com lacunas conhecidas.
- [-] LGPD: estrutura, páginas e tabelas existem; aceite V2/reaceite/cookie preferences persistidas e auditoria completa de aceites ainda dependem de rollout.
- [-] Analytics: vários endpoints existem, mas há contratos parciais, filtros incompletos e baixa cobertura específica em pontos gerenciais.
- [-] Medalhas/ranking: backend e UI existem, mas há risco de side effect em `GET /verificar` e necessidade de separar gates `analytics` e `medalhas`.
- [-] Comercialização: checklist go-to-market existe, mas piloto, landing, trial/upgrade e SLA comercial ainda precisam fechamento.
- [-] Cobertura de testes por capability: há suites e E2E importantes, mas a auditoria registra muitas capabilities sem cobertura forte.
- [-] RLS: estratégia e infraestrutura existem, mas o modo estrito/enforce deve seguir rollout gradual.
- [-] QR fixo de mesa: a auditoria encontrou QR de comanda e garçom na mesa implementados; QR fixo de mesa não deve ser considerado entregue.

## GATES DE ROADMAP

- **ROADMAP GATE 6 — RESTORE / DR: ✅ CLOSED — RESULT A.** A certificação comprova backup control plane, C3 OS cron, artefato e integridade, restore externo PostgreSQL 17, restore interno, limpeza do banco temporário, semântica de status, auditabilidade e lifecycle do incidente.
- **GATE 7 — TENANT ISOLATION: RELEASED.** O gate está liberado para planejamento posterior, mas Tenant Isolation não está concluído nem certificado. A classificação permanece parcial até auditoria rota a rota de `@Public`, `@SkipTenantGuard`, WebSocket, jobs, cache e exports.

Restrições da certificação: não foram definidos RPO, RTO ou SLA contratual. Retenção de longo prazo permanece pendência separada.

Fontes:

- [docs/business/go-to-market-checklist.md](../../docs/business/go-to-market-checklist.md)
- [docs/legal/lgpd-rollout-plan.md](../../docs/legal/lgpd-rollout-plan.md)
- [docs/legal/LGPD_COMPLIANCE_REPORT.md](../../docs/legal/LGPD_COMPLIANCE_REPORT.md)
- [docs/observability/production-observability.md](../../docs/observability/production-observability.md)
- [docs/sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md](../../docs/sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md)
- [docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_RELEASE_READINESS_RC1.md](../../docs/sessions/2026-06-25/RELATORIO_SPRINT_3_8_RELEASE_READINESS_RC1.md)

## PENDENTE

- [ ] `PUBLIC_COMANDA_TOKEN_SECRET` confirmado em GitHub Secrets, quando ainda não validado no ambiente alvo.
- [ ] Política completa de retenção de backup validada ao longo do tempo; C3, integridade e restore do Gate 6 já estão comprovados.
- [ ] Auditoria de órfãos em produção.
- [ ] NOT NULL amplo em `tenant_id`, somente após auditoria de órfãos.
- [ ] Landing page comercial com proposta de valor clara.
- [ ] Plano piloto: preço, features e limites comerciais.
- [ ] Fluxo trial -> pago definido.
- [ ] SLA comercial do piloto.
- [ ] Coleta ativa de NPS/feedback.
- [ ] Homologação de pagamento real antes de tratar billing como concluído.
- [ ] QR fixo de mesa, se o produto decidir manter essa oferta.
- [ ] Centralização futura de logs/observabilidade quando houver mais de uma instância.

---

# ROADMAP

## FASE 1 — Estabilização

Objetivo: manter produção confiável e reduzir regressões antes de ampliar escopo.

Itens:

- Fechar pendências P0/P1 de segurança, tenant, auth, FeatureGate e deploy.
- Preservar os controles C3 e restore certificados; validar a política completa de retenção em gate separado e nunca restaurar sobre produção.
- Corrigir contratos parciais antes de criar telas novas.
- Ampliar cobertura nas capabilities críticas sem cobertura forte.
- Atualizar `STATUS_PROJETO` a cada microsprint.

Critério de conclusão:

- CI verde, deploy seguro, backup validado, nenhuma pendência P0 aberta e relatório de estabilidade atualizado.

## FASE 2 — Experiência do Usuário

Objetivo: deixar fluxos existentes claros, responsivos e consistentes antes de vender mais.

Itens:

- Responsividade completa em desktop, notebook, tablet e celular.
- Estados de loading, erro e empty state em telas críticas.
- Melhorar ranking/medalhas com gates separados.
- Substituir mocks conhecidos por dados reais quando o backend já estiver seguro.
- Revisar telas financeiras e gerenciais para evitar números parciais como totais.

Critério de conclusão:

- Fluxos principais validados por viewport, role, plano e FeatureGate, sem mock enganoso em tela operacional.

## FASE 3 — Comercialização

Objetivo: preparar venda e operação com clientes reais.

Itens:

- Definir plano piloto.
- Publicar landing comercial.
- Fechar trial, upgrade e cobrança real.
- Definir SLA de suporte.
- Ativar coleta de feedback/NPS.
- Concluir checklist go-to-market.

Critério de conclusão:

- Cliente piloto pode entrar, operar, receber suporte, entender plano/preço e migrar para pagamento sem operação manual crítica.

## FASE 4 — Escalabilidade

Objetivo: escalar tenants e tráfego sem aumentar suporte proporcionalmente.

Itens:

- Revisar gargalos de export, analytics e queries pesadas.
- Evoluir observabilidade centralizada quando houver necessidade operacional.
- Avançar RLS de modo seguro conforme estratégia documentada.
- Validar load tests e WebSocket em cenário maior.
- Automatizar rotinas operacionais repetitivas.

Critério de conclusão:

- Métricas, alertas, health checks e runbooks cobrem operação multi-tenant com baixa intervenção manual.

## FASE 5 — Inteligência do SaaS

Objetivo: transformar dados operacionais em decisões de produto e negócio.

Itens:

- Dashboards gerenciais confiáveis.
- Analytics por plano e persona.
- Indicadores de adoção, churn, trial e uso de features.
- Alertas proativos para tenants em risco.
- Insights comerciais para Super Admin.

Critério de conclusão:

- Indicadores são confiáveis, auditáveis, tenant-safe e úteis para operação comercial.

---

# PRIORIZAÇÃO

## P0 — Obrigatório

Justificativa: quebra produção, dados, tenants, auth, deploy, banco ou segurança.

- Corrigir falhas que afetem login, autenticação, permissões ou multi-tenant.
- Corrigir deploy quebrado, migration falhando ou health crítico.
- Bloquear vazamento cross-tenant, bypass de FeatureGate ou auditoria crítica ausente.
- Validar backup/restore antes de mudanças destrutivas ou releases comerciais.

## P1 — Muito importante

Justificativa: reduz risco operacional e prepara venda com segurança.

- Separar gates de ranking/medalhas.
- Corrigir endpoints analytics parciais antes de novas telas.
- Validar go-to-market pendente.
- Completar rollout LGPD sem bloquear usuários existentes.
- Melhorar cobertura de testes das capabilities críticas.

## P2 — Melhoria

Justificativa: melhora UX e reduz suporte, mas não deve furar P0/P1.

- Polir responsividade e estados vazios.
- Substituir mocks por dados reais em telas já seguras.
- Melhorar dashboards e relatórios não críticos.
- Refinar fluxos de suporte, incidentes e Super Admin.

## P3 — Futuro

Justificativa: depende de escala, clientes pagantes ou decisão de produto.

- QR fixo de mesa.
- Observabilidade centralizada completa.
- Inteligência comercial avançada.
- Multi-unidade/white-label avançado.
- Automações preditivas.

---

# REUTILIZAÇÃO

Antes de criar qualquer código:

1. Pesquisar documentação existente.
2. Pesquisar implementação existente.
3. Reutilizar o que já existe.
4. Generalizar apenas quando reduzir duplicação real.
5. Nunca duplicar página, hook, service, repository, controller, DTO, componente, modal, card ou formulário.
6. Sempre justificar novos componentes no relatório.

Fontes úteis:

- [docs/architecture/SAFE_CHANGE_GUIDE.md](../../docs/architecture/SAFE_CHANGE_GUIDE.md)
- [docs/sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md](../../docs/sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md)

---

# FRONTEND

Meta permanente:

- Desktop
- Notebook
- Tablet
- Celular
- Sempre responsivo
- Sempre intuitivo
- Sempre acessível

Sempre validar:

- Loading
- Erro
- Empty State
- Permissões
- FeatureGate
- Planos
- Cargo
- Overflow
- Performance

Não criar tela nova sem verificar rotas, services, hooks e componentes existentes. Não exibir dado parcial como se fosse total confiável.

---

# BACKEND

Nunca quebrar:

- Multi-tenant
- Autenticação
- Permissões
- Auditoria
- FeatureGate
- Cache
- Planos
- Integrações

Sempre validar testes compatíveis com a alteração. Contrato financeiro, jurídico, LGPD ou de dados pessoais exige auditoria específica antes de expor em frontend.

---

# PRODUÇÃO

O sistema está em produção.

Nenhuma tarefa pode:

- Quebrar deploy.
- Quebrar banco.
- Quebrar autenticação.
- Quebrar FeatureGate.
- Quebrar tenants.
- Quebrar auditoria.
- Quebrar planos.

Regras permanentes:

- Nunca executar `docker build` na VM.
- Nunca executar `npm install` na VM.
- Nunca apagar volumes Docker.
- Nunca alterar infraestrutura sem autorização.
- Deploy backend aprovado é manual explícito via GitHub Actions `workflow_dispatch` com `deploy_strategy=blue-green`; push/merge em `main` não é autorização de deploy backend.

Fonte:

- [docs/deploy/production-deploy.md](../../docs/deploy/production-deploy.md)

---

# DEFINIÇÃO DE PRONTO

Uma funcionalidade somente será considerada pronta quando:

- [ ] Código concluído.
- [ ] Frontend responsivo.
- [ ] Backend validado.
- [ ] Permissões conferidas.
- [ ] FeatureGate conferido.
- [ ] Plano conferido.
- [ ] Testes executados.
- [ ] Documentação atualizada.
- [ ] `STATUS_PROJETO` atualizado.
- [ ] Relatório gerado.

Se algum item não se aplica, justificar no relatório.

---

# MICROSPRINT

Toda microsprint deve terminar contendo:

- Objetivo.
- Arquivos alterados.
- Arquivos criados.
- Testes.
- Resultado.
- Pendências.
- Próxima microsprint.

Usar [docs/sessions/CONVENCAO.md](../../docs/sessions/CONVENCAO.md) como referência para relatórios de sessão.

---

# META PARA COMERCIALIZAÇÃO

O objetivo do produto é:

- Conseguir atender clientes reais.
- Escalar sem aumentar suporte.
- Reduzir bugs.
- Melhorar UX.
- Garantir estabilidade.
- Automatizar processos.
- Reduzir operações manuais.

Comercialização não pode avançar à custa de estabilidade, tenant isolation, autenticação, auditoria ou confiança dos dados.

---

# FILOSOFIA DO PUBSYSTEM

Todas as decisões devem seguir esta ordem:

1. Primeiro estabilidade.
2. Depois reutilização.
3. Depois simplicidade.
4. Depois performance.
5. Depois novas funcionalidades.

Nunca inverter essa ordem.

Quando houver conflito entre velocidade e segurança, escolher segurança. Quando houver conflito entre novidade e reaproveitamento, reaproveitar. Quando houver conflito entre escopo e produção, proteger produção.

---

## Incidente P0 — Docker/Oracle

**Status:** auditoria concluída; sem mudança operacional.

**Fase atual:** Freeze e preservação (IN_PROGRESS).

**Bloqueio:** estado atual da VM, backup recuperável e quota OCI não comprovados.

**Estratégia recomendada:** NO-GO até diagnóstico read-only, backup e restore isolado aprovados; ARM não é elegível enquanto a certificação estiver parcial.

**Próxima ação segura:** Production Read-Only Diagnostic e inventário OCI, sem iniciar/parar serviços.

**Documentos históricos citados:** `docs/2026-07-31-P0-auditoria-docker-oracle.md`, `docs/roadmaps/2026-07-31-P0-RECUPERACAO-DOCKER-ORACLE.md` e `docs/sessions/2026-07-31/RELATORIO_SESSAO_RECUPERACAO_DOCKER_VM.md`. Se não estiverem versionados no baseline auditado, tratar como referência histórica local e não como evidência disponível.

**Última atualização:** 2026-07-31.
