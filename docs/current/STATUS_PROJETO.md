# STATUS DO PUBSYSTEM

> NOTA DE GOVERNANÇA — 2026-08-10
>
> Este documento deve ser lido como visão executiva e hipótese inicial, não como prova isolada de funcionamento. A auditoria aceita em 2026-08-10 identificou que o estado real deve ser confirmado por evidência cruzada: documentação, código atual de `origin/main`, testes, CI, runtime e produção.
>
> ÚLTIMA EVIDÊNCIA DISPONÍVEL, não verificação executada agora:
>
> - MAIN/runtime certificado no Gate 6: `13767fca1e734fc72d9b1c7ccf657a85dd474cce`.
> - CI/CD Pipeline principal em `main` ficou verde após esses merges.
> - Deploy backend/Oracle não é mais autorizado por push/merge em `main`; o caminho oficial é GitHub Actions `workflow_dispatch` com `deploy_strategy=blue-green`.
> - O último deploy backend Blue-Green auditado foi manual, teve health externo confirmado e não acionou rollback.
> - Infra health foi comprovado nesse ciclo, mas business capability health não foi comprovado para todas as jornadas.
> - Backup C3, restore/DR e auditabilidade foram certificados no Roadmap Gate 6; retenção de longo prazo continua uma pendência separada.
> - Billing automático real permanece NÃO COMPROVADO.
> - LGPD operacional permanece PARCIAL.
> - Multi-tenant permanece PARCIALMENTE COMPROVADO, exigindo certificação rota a rota.
> - Analytics/medalhas permanecem PARCIAIS e não devem ser tratados como fonte gerencial totalmente confiável sem certificação.
> - Cliente piloto pagante: possível somente COM RESTRIÇÕES operacionais.
> - Comercialização ampla: NÃO certificada.
>
> Para novas tarefas de IA, seguir `.agents/README.md` e `.agents/core/PROTOCOLO_FERRAMENTAS.md` antes de concluir qualquer estado como pronto.

**Data da atualização:** 2026-12-16 (delta local OP41 PROD-04)
**Última revisão:** 2026-12-16 (escopo PROD-04 candidato; demais itens preservam a origem histórica abaixo)
**Origem das informações:** consolidação da documentação existente em `docs/current`, `docs/architecture`, `docs/sessions`, `docs/deploy`, `docs/security`, `docs/business`, `docs/plans`, `docs/legal`, `docs/observability` e `.agents`.

**Memória operacional contínua:** [relatório canônico e histórico de sessões](./RELATORIO_OPERACIONAL_CONTINUO.md). Este relatório registra continuidade; não substitui evidências técnicas nem certifica runtime ou prontidão de release.

## CERTIFICAÇÃO DR — ROADMAP GATE 6

- MAIN/runtime certificado: `13767fca1e734fc72d9b1c7ccf657a85dd474cce`.
- BACKUP CONTROL PLANE: COMPROVADO.
- C3 OS CRON: COMPROVADO.
- CANONICAL BACKUP: COMPROVADO.
- EXTERNAL PG17 RESTORE: COMPROVADO.
- INTERNAL RESTORE: COMPROVADO.
- RESTORE AUDITABILITY: COMPROVADA.
- BACKUP MONITOR: OK.
- FALSE `NOT_CONFIGURED`: ELIMINADO.
- INCIDENT LIFECYCLE: CLOSED.
- ACTIVE DR P0: NÃO.
- ACTIVE DR P1: NÃO.
- **ROADMAP GATE 6 — RESTORE / DR: ✅ CLOSED — RESULT A.**
- **GATE 7 — TENANT ISOLATION: RELEASED.** Tenant Isolation permanece parcial e não está marcado como concluído.

Resíduos não bloqueantes permanecem em backlog: `CI-ENV-UPDATE-001` (OPEN/P2), `DR-LAB-CLEANUP-RESIDUAL-001` (OPEN/NON-BLOCKING), `DR-EXTERNAL-PG17-CLEANUP-001` (C — PARTIAL), `DRA-001`, `DRA-002`, `DRA-006`, `DRA-008` e `DRA-009`.

**Documentos consultados:**

- [.agents/core/Agents.md](../../.agents/core/Agents.md)
- [.agents/core/AGENTE_IDE_ROADMAP.md](../../.agents/core/AGENTE_IDE_ROADMAP.md)
- [docs/current/README.md](./README.md)
- [docs/current/ARQUITETURA.md](./ARQUITETURA.md)
- [docs/current/CAPABILITIES.md](./CAPABILITIES.md)
- [docs/current/MAPA_DOMINIO_PUBSYSTEM.md](./MAPA_DOMINIO_PUBSYSTEM.md)
- [docs/current/PERMISSOES.md](./PERMISSOES.md)
- [docs/current/REGRAS_NEGOCIO.md](./REGRAS_NEGOCIO.md)
- [docs/current/SEGURANCA.md](./SEGURANCA.md)
- [docs/architecture/MASTER_ARCHITECTURE.md](../architecture/MASTER_ARCHITECTURE.md)
- [docs/architecture/SAFE_CHANGE_GUIDE.md](../architecture/SAFE_CHANGE_GUIDE.md)
- [docs/deploy/production-deploy.md](../deploy/production-deploy.md)
- [docs/business/go-to-market-checklist.md](../business/go-to-market-checklist.md)
- [docs/plans/tenant-plan-feature-access.md](../plans/tenant-plan-feature-access.md)
- [docs/legal/lgpd-rollout-plan.md](../legal/lgpd-rollout-plan.md)
- [docs/legal/LGPD_COMPLIANCE_REPORT.md](../legal/LGPD_COMPLIANCE_REPORT.md)
- [docs/observability/production-observability.md](../observability/production-observability.md)
- [docs/security/fase15-final-review.md](../security/fase15-final-review.md)
- [docs/sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md](../sessions/2026-07-02/RELATORIO_AUDITORIA_BACKEND_PRONTO_PARA_FRONTEND.md)
- `docs/sessions/2026-07-24/INCIDENTE_P0_LOGIN_502.md` — referência histórica local; se ausente no baseline versionado, não tratar como evidência disponível.
- `docs/sessions/2026-07-24/INVENTARIO_OCI_SEGUNDA_VM.md` — referência histórica local; se ausente no baseline versionado, não tratar como evidência disponível.
- `docs/architecture/PLANO_NOVA_INFRAESTRUTURA_SEM_DOWNTIME.md` — referência histórica local; se ausente no baseline versionado, não tratar como evidência disponível.

Este documento é a fonte oficial do estado atual. Ele resume e referencia; não substitui os documentos técnicos.

## Documentação Principal

- [.agents/README.md](../../.agents/README.md)
- [.agents/core/Agents.md](../../.agents/core/Agents.md)
- [.agents/core/AGENTE_IDE_ROADMAP.md](../../.agents/core/AGENTE_IDE_ROADMAP.md)
- [.agents/core/CHECKLIST_FRONTEND.md](../../.agents/core/CHECKLIST_FRONTEND.md)
- [.agents/core/CHECKLIST_BACKEND.md](../../.agents/core/CHECKLIST_BACKEND.md)
- [.agents/core/CHECKLIST_PR.md](../../.agents/core/CHECKLIST_PR.md)
- [.agents/core/CHECKLIST_DEPLOY.md](../../.agents/core/CHECKLIST_DEPLOY.md)
- [.agents/core/PADROES_UI.md](../../.agents/core/PADROES_UI.md)

---

# VISÃO GERAL

| Área | Status | Situação |
|---|---|---|
| Produção | 🟡 Parcial | Serviço restaurado após P0 de 2026-07-24; causa identificada como auto-refresh do Docker Snap, mas correção preventiva ainda pendente. |
| Backend | 🟡 Parcial | Módulos principais implementados, mas há endpoints analytics/medalhas/clientes/pagamentos classificados como parciais ou com ajuste necessário. |
| Frontend | 🟡 Parcial | Fluxos principais e Super Admin existem, mas há mocks/telas a conectar a dados reais e validação responsiva permanente pendente por microsprint. |
| Infraestrutura | 🟡 Parcial | Blue-green, health e rollback existem; incidente P0 comprovou risco operacional no Docker Snap auto-refresh/containerd. |
| Segurança | 🟢 Estável | Hardening Fase 15 aprovado, multi-tenant, auth, FeatureGate, Sentry e guards documentados; manter auditoria contínua. |
| Documentação | 🟡 Parcial | Base ampla e agora com documentos mestre; existem conflitos históricos e checklists obrigatórios ainda ausentes em `.agents`. |
| Comercialização | 🟡 Parcial | Checklist go-to-market existe; piloto, landing, trial->pago, SLA comercial, NPS e billing real seguem pendentes/parciais. |

---

# ROADMAP EXECUTIVO

## ESTABILIZAÇÃO

- [x] Constituição de IA criada.
- [x] Roadmap oficial criado.
- [x] Deploy blue-green documentado.
- [-] `STATUS_PROJETO` criado agora e deve ser mantido por microsprint.
- [x] Backup/restore/DR certificado no Roadmap Gate 6; novas validações dependem de regressão ou mudança operacional.
- [-] P0 2026-07-24 mitigado: login/API restaurados, mas prevenção contra auto-refresh do Docker Snap ainda pendente.
- [ ] Criar checklists obrigatórios em `.agents`: frontend, backend, UI, PR e deploy.

## UX

- [x] Fluxos operacionais principais documentados.
- [-] Responsividade deve ser validada por tela e viewport.
- [-] Estados de loading, erro e empty state precisam ser verificados por microsprint.
- [-] Ranking/medalhas exigem separação de gates.
- [ ] Eliminar mocks ou estados "em desenvolvimento" em telas com backend já pronto.

## BACKEND

- [x] Módulos operacionais principais existem.
- [x] Guards, roles, FeatureGate e multi-tenant documentados.
- [-] Analytics possui endpoints parciais ou contratos a revisar.
- [-] Medalhas possui efeitos colaterais e cobertura limitada.
- [-] Clientes possui contrato público/CPF que exige cuidado.
- [ ] Corrigir `GET /analytics/garcons/:id/estatisticas` antes de expansão visual relevante.

## FRONTEND

- [x] Rotas por persona documentadas.
- [x] Super Admin e operação principal possuem UI.
- [-] Caixa histórico usa backend pronto, mas há registro de tela ainda mockada em auditoria.
- [-] Planos/FeatureGate devem ser sempre conferidos por tela.
- [ ] Validar responsividade completa antes de marcar novas telas como prontas.

## SEGURANÇA

- [x] Segurança Fase 15 aprovada para produção.
- [x] WebSocket público protegido.
- [x] Refresh token httpOnly e JWT_SECRET mínimo documentados.
- [-] RLS possui estratégia progressiva, mas modo strict/enforce depende de rollout.
- [ ] Confirmar segredo `PUBLIC_COMANDA_TOKEN_SECRET` no ambiente alvo quando aplicável.

## SUPER ADMIN

- [x] Tenants, planos, suporte, incidentes, backups, erros, leads e auditoria aparecem como implementados/documentados.
- [x] Hard delete foi endurecido e documentado em contexto específico.
- [-] PaymentController/PlanController aparecem como áreas críticas para auditoria futura no histórico de Super Admin.
- [-] Incidentes antigos de hard delete devem ser investigados/fechados quando aplicável.

## COMERCIALIZAÇÃO

- [x] Leads comerciais e onboarding documentados.
- [-] Planos existem, mas plano piloto comercial ainda precisa definição.
- [-] Fluxo trial existe em política, mas trial->pago precisa fechamento.
- [ ] Landing comercial com proposta de valor clara.
- [ ] SLA comercial do piloto.
- [ ] Coleta ativa de NPS/feedback.

## OBSERVABILIDADE

- [x] Logging, requestId, Sentry opcional, AlertService, health, ready e internal status documentados.
- [-] Sem log centralizado tipo ELK/Grafana.
- [-] BullMQ stats dependem do Redis ativo/configurado.
- [ ] Evoluir observabilidade centralizada quando houver mais de uma instância.

## BILLING

- [x] Planos, features e controle por plano documentados.
- [-] Cobrança/pagamento existe parcialmente.
- [-] Métricas financeiras Super Admin usam aproximações em pontos documentados.
- [ ] Homologação de cobrança real antes de tratar billing como pronto.

## LGPD

- [x] Páginas legais e tabelas base existem.
- [-] Aceite V2 permanece sob feature flag; cadastro usa versões servidas pela API e valida a correspondência antes de provisionar.
- [-] Reaceite autenticado de Termos/Privacidade v1.1 registra versão ativa, identidade/tenant, data, IP e user-agent em transação; cobertura sintética desta unidade não equivale a rollout produtivo.
- [-] Persistência de preferências de cookies e auditoria ampla LGPD continuam pendentes.
- [ ] Ativar as flags e aplicar migration somente após revisão e release autorizada.

## ESCALABILIDADE

- [x] Base multi-tenant, Redis/Socket.IO adapter e plano de escala documentados.
- [-] Load tests não são automáticos.
- [-] Export/analytics podem precisar paginação/limites para tenants grandes.
- [ ] Validar escala real conforme crescimento de clientes.

---

# FUNCIONALIDADES

| Domínio | Status | Observações | Pendências |
|---|---|---|---|
| Autenticação | 🟢 Estável | JWT, refresh httpOnly, roles e guards documentados. | Manter regressão coberta em qualquer mudança de auth. |
| Pedidos | 🟢 Estável | Máquina de estado, WebSocket e regras de posse documentadas. | Não alterar estados sem ADR/testes. |
| Cardápio | 🟡 Parcial | Dependência externa em 2026-07-24: módulo corrigido e testes específicos aprovados, mas certificação verde depende de build frontend global sem falha de `next/font`/Google Fonts. | Manter isolamento de storage por tenant e validar build frontend quando rede permitir `next/font` ou fonte local. |
| Mesas | 🟢 Estável | CRUD, mapa e relacionamento com ambiente documentados. | QR fixo de mesa não está implementado. |
| Garçom | 🟡 Parcial | Fluxos de pedido, retirada, entrega e ranking existem. | Separar analytics/medalhas; validar efeitos colaterais. |
| Caixa | 🟡 Parcial | Operação de caixa existe e endpoints financeiros avançados estão documentados. | Histórico real no frontend e cuidado com telas financeiras. |
| Cozinha | 🟢 Estável | Fluxos de preparo/status em tempo real documentados. | E2E específico por capability ainda deve ser ampliado. |
| Bar | 🟢 Estável | BARTENDER aparece como preparo equivalente a COZINHEIRO em capabilities. | Cobertura específica isolada é baixa/parcial. |
| Agenda | 🟢 Estável | Agenda/eventos aparecem como features por plano. | Validar FeatureGate por plano em novas telas. |
| Eventos | 🟢 Estável | Eventos e páginas públicas documentados. | Não prometer QR fixo de mesa por docs antigas/marketing. |
| Delivery | 🟡 Parcial | Ponto de entrega e deixar-no-ambiente existem. | Modelo de delivery completo não foi tratado como produto final separado. |
| Comanda Digital | 🟢 Estável | QR de comanda e rotas públicas existem; WebSocket público protegido. | Confirmar segredo em ambiente alvo e smoke manual quando necessário. |
| Relatórios | 🟡 Parcial | Analytics e relatórios existem, mas há contratos parciais. | Corrigir filtros/amostragens antes de dashboards comerciais. |
| Super Admin | 🟢 Estável | Tenants, planos, incidentes, backups, suporte, leads e auditoria documentados. | Auditorias futuras em payment/plan e incidentes antigos. |
| Suporte | 🟢 Estável | Tickets, anexos, notificações e Super Admin support documentados. | Definir SLA comercial do piloto. |
| Planos/FeatureGate | 🟢 Estável | Fonte oficial em `tenant-plan-feature-access.md`. | Testes manuais por plano devem ser executados em alterações. |
| Billing | 🟡 Parcial | Planos e payment existem; cobrança real não está pronta como comercial. | Homologar gateway e confiabilidade financeira. |
| LGPD/Legal | 🟡 Parcial | Jornada de reaceite v1.1 implementada e testada em laboratório sintético nesta candidata; flags seguem desativadas por padrão. | Revisão/merge, migration em release autorizada, rollout das flags e persistência de cookies. |
| Observabilidade | 🟡 Parcial | Base mínima implementada. | Centralização futura e lacunas documentadas. |

---

# DÍVIDA TÉCNICA

## Alta

- Analytics com endpoint de estatísticas do garçom usando parâmetro incorreto em auditoria de 2026-07-02. Justificativa: pode quebrar tela ou gerar dado incorreto.
- Métricas financeiras/pagamentos com confiabilidade parcial em pontos documentados. Justificativa: impacto comercial e contábil.
- Retenção de backup ao longo de toda a política ainda não foi certificada. Justificativa: o Gate 6 comprovou C3, integridade e restore, mas não um ciclo completo de retenção histórica.

## Média

- Separação de FeatureGate entre `analytics` e `medalhas`. Justificativa: plano com uma feature sem a outra pode quebrar experiência.
- LGPD rollout parcial. Justificativa: aceite/reaceite versionados estão cobertos nesta candidata, mas flags, cookies e validação no runtime produtivo continuam pendentes.
- Cobertura de testes por capability ainda fraca em muitos pontos. Justificativa: risco de regressão em produção.
- Observabilidade sem centralização. Justificativa: aceitável hoje, mas limita escala.

## Baixa

- QR fixo de mesa não implementado. Justificativa: é decisão de produto futura, não deve ser anunciado como entregue.
- Riscos aceitos da Fase 15 como rate limit específico de export e paginação de export. Justificativa: documentados para versão futura.
- E2E específico para BARTENDER isolado. Justificativa: cobertura parcial via jornada operacional.

---

# RISCOS

| Risco | Impacto | Probabilidade | Prioridade |
|---|---|---:|---|
| Multi-tenant regressivo | Vazamento ou corrupção cross-tenant. | Média | P0 |
| Retenção de backup não comprovada integralmente | Risco operacional caso a política de retenção futura diverja do esperado. | Média | P2 |
| Billing parcial | Cobrança incorreta, perda comercial ou suporte manual. | Alta | P1 |
| LGPD parcial | Risco jurídico/compliance e evidência incompleta de aceite. | Média | P1 |
| Observabilidade limitada | Diagnóstico lento em incidentes de escala. | Média | P2 |
| Dependências/vulnerabilidades frontend | Quebra de build ou risco de segurança. | Média | P1 |
| Infraestrutura/manual na VM | Indisponibilidade por build/install/limpeza indevida. | Média | P0 |
| Docker Snap auto-refresh | Containers críticos podem parar fora da janela de deploy e gerar 502 sem pipeline falhar. | Alta | P0 |
| Nova infraestrutura | Segunda VM, OCI networking, staging isolado e estratégia de dados ainda não inventariados/aprovados. | Alta | P0 |
| Deploy/migration | Boot falhar ou schema incompatível. | Média | P0 |
| Analytics parcial | Decisão gerencial com números incompletos. | Alta | P1 |
| Rotas públicas com dados pessoais | Exposição indevida se contrato for ampliado sem auditoria. | Média | P1 |

---

# PRODUÇÃO

| Item | Status | Evidência documental |
|---|---|---|
| Blue Green | 🟢 Estável | `production-deploy.md` define blue-green via GitHub Actions manual explícito; push/merge em `main` não autoriza deploy backend. |
| CI/CD | 🟢 Estável | Gates de backend, frontend, tenant-isolation, security e deploy documentados. |
| Health | 🟢 Estável | `/health` documentado e usado em deploy. |
| Readiness | 🟢 Estável | `/health/ready` documentado com DB, Redis, BullMQ, RLS e SMTP. |
| Rollback | 🟢 Estável | Rollback aprovado via `rollback-global.sh` ou CI. |
| Docker | 🟡 Parcial | Build na VM proibido; imagem construída no runner CI. P0 2026-07-24 mostrou parada de `pub-postgres` e `pub-backend-blue` após auto-refresh do Docker Snap. |
| Banco | 🟡 Parcial | PostgreSQL em produção e migrations automáticas; auditoria de órfãos/NOT NULL ampla pendente. |
| Redis | 🟡 Parcial | Redis documentado; alguns recursos/metrics dependem de estar ativo/configurado. |
| BullMQ | 🟡 Parcial | Usado em auditoria/observabilidade; stats limitados quando Redis não está ativo. |
| SMTP | 🟡 Parcial | Email/SMTP documentado; deve ser validado por fluxo quando tarefa envolver lifecycle/onboarding. |
| Backup | 🟡 Parcial | Control plane, C3, integridade, restore externo/interno e auditabilidade certificados no Gate 6; retenção integral permanece pendente. |

Regras absolutas de produção:

- Não executar `docker build` na VM.
- Não executar `npm install` na VM.
- Não apagar volumes Docker.
- Não alterar infraestrutura sem autorização.
- Não alterar migrations existentes sem análise completa.
- Nenhum módulo recebe selo verde sem smoke de produção e confirmação de containers críticos ativos: PostgreSQL healthy, Redis ativo, backend healthy, health externo 200, readiness externo 200, ausência de restart loop e logs recentes verificados.

---

# PRONTIDÃO PARA COMERCIALIZAÇÃO

| Item | Status | Observação |
|---|---|---|
| Cadastro | 🟢 Estável | Onboarding/provisioning e leads documentados. |
| Planos | 🟢 Estável | Tabela `plans`, fallback e gestão Super Admin documentados. |
| FeatureGate | 🟢 Estável | Backend/frontend documentados como ativos em produção. |
| Billing | 🟡 Parcial | Planos/cobrança existem, mas cobrança real ativa não está fechada. |
| Landing | 🔴 Crítico | Go-to-market registra landing comercial pendente. |
| Suporte | 🟢 Estável | Suporte tenant/global documentado. |
| CRM | 🟡 Parcial | Leads comerciais existem; customer success/comercial completo não está documentado como pronto. |
| LGPD | 🟡 Parcial | Estrutura legal existe; rollout completo pendente. |
| Contrato | 🟡 Parcial | Páginas jurídicas existem; versões/aceite/reaceite precisam rollout. |
| NPS | 🔴 Crítico | Modal de avaliação existe, mas coleta ativa aparece pendente. |
| Analytics | 🟡 Parcial | Endpoints existem, mas contratos e confiabilidade de alguns relatórios são parciais. |
| Customer Success | 🔴 Crítico | Não encontrado como processo pronto; precisa definição para escala comercial. |

**Conclusão:** o sistema tem base operacional forte, mas ainda não deve ser marcado como totalmente pronto para comercialização ampla enquanto billing real, landing, plano piloto, SLA, NPS, LGPD completo e validações de backup/comercialização estiverem parciais ou pendentes.

---

# MICROSPRINT ATUAL

Modelo permanente. Preencher somente com dados reais da microsprint ativa.

| Campo | Valor |
|---|---|
| Objetivo | A preencher |
| Arquivos | A preencher |
| Status | A preencher |
| Testes | A preencher |
| Pendências | A preencher |
| Próximo passo | A preencher |
| Responsável | A preencher |
| Data | A preencher |

---

# HISTÓRICO

Modelo permanente. Nunca remover histórico; acrescentar novas linhas ao final.

| Sprint | Objetivo | Resultado | Data | Arquivos |
|---|---|---|---|---|
| Modelo | A preencher | A preencher | A preencher | A preencher |
| Certificacao Dashboard | Auditar prontidao do modulo Dashboard para cliente pagante. | PARCIAL: teste unitario e typecheck passaram; build frontend falhou por Google Fonts; e2e backend bloqueado por Redis/Postgres locais; divergencia GERENTE x avaliacoes registrada. | 2026-07-24 | `docs/sessions/2026-07-24/RELATORIO_CERTIFICACAO_DASHBOARD.md` |
| Certificacao Dashboard - fechamento | Corrigir divergencia Dashboard x permissoes de avaliacoes. | CERTIFICADO: frontend alinhado ao backend; ADMIN consulta estatisticas de satisfacao; GERENTE nao consulta endpoint sem permissao. Problemas globais de build/e2e movidos para backlog tecnico. | 2026-07-24 | `frontend/src/app/(protected)/dashboard/page.tsx`, `frontend/src/app/(protected)/dashboard/page.test.tsx`, `docs/sessions/2026-07-24/RELATORIO_CERTIFICACAO_DASHBOARD.md` |
| Certificacao Cardapio | Auditar e corrigir fluxo Cardapio para cliente pagante. | DEPENDENCIA EXTERNA: rota legada sem implementacao redirecionada; cardapio publico com loading/erro explicitos; produto inativo bloqueado em novas criacoes de pedido; docs de permissao Produto alinhadas para ADMIN/GERENTE + Feature.PRODUTOS. Build frontend global segue bloqueado por fetch de Google Fonts. | 2026-07-24 | `frontend/src/app/(protected)/dashboard/cardapio/page.tsx`, `frontend/src/app/(protected)/dashboard/cardapio/page.test.tsx`, `frontend/src/app/(cliente)/cardapio/[comandaId]/CardapioClientPage.tsx`, `frontend/src/app/(cliente)/cardapio/[comandaId]/CardapioClientPage.test.tsx`, `backend/src/modulos/pedido/pedido.service.ts`, `backend/src/modulos/pedido/pedido.service.spec.ts`, `docs/sessions/2026-07-24/RELATORIO_CERTIFICACAO_CARDAPIO.md` |
| Incidente P0 Login 502 | Investigar e mitigar API/login retornando 502 em producao. | MITIGADO: Postgres e backend blue reiniciados sem build/install/migration/env; causa identificada como auto-refresh do Docker Snap/containerd. CORRECAO PREVENTIVA PENDENTE. | 2026-07-24 | `docs/sessions/2026-07-24/INCIDENTE_P0_LOGIN_502.md` |

---

# BACKLOG PÓS-GATE 6

- `CI-ENV-UPDATE-001`: OPEN / P2; erro de `sed` observado no deploy, com env final estruturalmente válido nas certificações.
- `DR-LAB-CLEANUP-RESIDUAL-001`: OPEN / NON-BLOCKING; higiene local residual, sem impacto em produção ou recoverability.
- `DR-EXTERNAL-PG17-CLEANUP-001`: C — PARTIAL; export removido e porta 55432 sem listener, mas container/volume/network não comprovados como ausentes.
- `DRA-001`, `DRA-002`, `DRA-006`, `DRA-008` e `DRA-009`: backlog conforme severidade original.

Nenhum item acima é DR causal ativo ou reabre o Gate 6.

# PRÓXIMAS PRIORIDADES

## P0

- Preservar o control plane C3 certificado e validar retenção apenas em microsprint própria, sem reabrir o Gate 6 sem nova evidência causal.
- Proteger qualquer mudança que toque multi-tenant, autenticação, permissões, deploy, banco, FeatureGate ou auditoria.
- Corrigir prevenção do P0 de Docker Snap auto-refresh antes de retomar certificação de Categorias ou conceder novos selos verdes.
- Inventariar e aprovar a segunda VM Oracle, rede privada, storage, staging isolado e estratégia de migração sem downtime conforme o plano histórico `docs/architecture/PLANO_NOVA_INFRAESTRUTURA_SEM_DOWNTIME.md`, quando esse documento estiver disponível no baseline auditado.
- Obter acesso somente leitura à tenancy OCI e concluir o inventário de quotas, shapes, rede, storage e custos antes de qualquer provisionamento.
- Adicionar smoke de produção e confirmação de containers críticos ativos ao processo de certificação.

## P1

- Corrigir analytics/medalhas antes de novas telas dependentes desses contratos.
- Validar pendências go-to-market críticas.
- Completar rollout LGPD sem quebrar usuários existentes.
- Ampliar cobertura de testes em capabilities críticas.

## P2

- Resolver backlog tecnico global de build frontend local com `next/font`/Google Fonts sem bloquear modulos ja certificados.
- Resolver backlog tecnico global de e2e local com Redis/Postgres de teste disponiveis.
- Polir responsividade e estados de UI por fluxo.
- Substituir mocks por dados reais quando backend e gates já estiverem seguros.
- Refinar dashboards, relatórios, suporte, incidentes e Super Admin.

## P3

- QR fixo de mesa, se aprovado como produto.
- Observabilidade centralizada completa.
- Inteligência comercial avançada.
- Multi-unidade, white-label e automações futuras.

---

# OP41 — PROD-04 timestamp de fechamento (2026-12-16)

- Candidata local sobre main `217e7fded81edfd6ba9bd985a479eff6a8b2f0dd`: novo `Comanda.dataFechamento` nullable, preenchido dentro da transação existente de fechamento; migration aditiva forward-only `1797379200000-AddComandaDataFechamento`.
- Evidência local: quatro testes focais passaram e `tsc --noEmit` passou. A migration não foi executada em PostgreSQL; runtime e produção continuam não verificados. PROD-04 não está certificado.
- Não há backfill: horários de registros históricos permanecem desconhecidos (`NULL`), sem inferência a partir de movimentações de caixa.
- Rollback: `down()` falha intencionalmente para impedir descarte de timestamps coletados. A coluna nullable aditiva é ignorada por versões anteriores; não houve deploy nem rollback de aplicação.
- Relatório e limites: [PROD04-CLOSE-TIMESTAMP-CANDIDATE.md](../sessions/2026-12-16/operacao-41/PROD04-CLOSE-TIMESTAMP-CANDIDATE.md).

# CONFLITOS DE DOCUMENTAÇÃO

- Alguns documentos históricos citam versões antigas de stack, como Next.js 15/16.2.6 e NestJS 10/11. Usar documentos atuais e código como fonte final.
- Documentos antigos citam `rollback.sh`; documentação de deploy atual orienta `rollback-global.sh` e CI/CD.
- Go-to-market registra `SUPER_ADMIN_HARD_DELETE_ENABLED=false`, enquanto documentação mais recente de Super Admin/Hard Delete descreve migração para autorização temporária e kill switch. Usar a documentação mais recente de hard delete para novas tarefas dessa área.
- Alguns relatórios antigos descrevem comandos manuais em VM; a Constituição e `production-deploy.md` proíbem build/install/git pull na VM sem autorização.
- `MAPA_DOMINIO_PUBSYSTEM.md` cita versões locais antigas em seu diagrama; para stack de produção, priorizar `MASTER_ARCHITECTURE.md` e `production-deploy.md`.
- Resolvido em 2026-07-24: o Dashboard permite `GERENTE`, mas `/avaliacoes/estatisticas/hoje` no backend nao inclui `GERENTE`; a UI foi alinhada para nao consultar nem renderizar dado real de satisfacao para GERENTE.
- Resolvido em 2026-07-24: `CAPABILITIES.md`, `API.md` e `ARQUITETURA.md` descreviam Produto/Cardapio como ADMIN-only ou rota antiga; o codigo atual e os testes indicam `ADMIN`/`GERENTE` com `Feature.PRODUTOS`, e a rota antiga `/dashboard/cardapio` agora redireciona para `/dashboard/admin/cardapio`.

---

# COMO ESTE DOCUMENTO DEVE SER MANTIDO

Toda microsprint deve atualizar este documento.

Toda nova funcionalidade deve alterar o status correspondente.

Nenhuma funcionalidade pode ser marcada como concluída sem testes compatíveis e relatório.

Sempre sincronizar com:

- [.agents/core/AGENTE_IDE_ROADMAP.md](../../.agents/core/AGENTE_IDE_ROADMAP.md)
- [.agents/core/Agents.md](../../.agents/core/Agents.md)

Este documento deve continuar como dashboard executivo, sem copiar documentação inteira.

---

# REGRAS DE ATUALIZAÇÃO

Ao finalizar qualquer tarefa, a IA deverá:

1. Atualizar o status.
2. Atualizar a data.
3. Atualizar a próxima prioridade.
4. Atualizar riscos quando necessário.
5. Atualizar histórico quando aplicável.
6. Nunca remover histórico.
7. Nunca apagar funcionalidades.
8. Somente evoluir o documento.

Se houver divergência entre documentação e código, registrar em "Conflitos de Documentação" e não resolver automaticamente sem análise específica.

## OP78-FINAL — 2026-12-31

- #752 integrada em `ac3904f689091a66ce6af71b075df021066aeb12`; PG17 pós-merge `52958313257` PASS. CI/CD pós-merge `52958313145` estava em execução na última consulta.
- Prova GCS `52958435316` chegou ao roundtrip e à exclusão da geração sintética, mas falhou ao verificar a tombstone soft-delete. O restore PostgreSQL A/B foi pulado; cleanup do container descartável passou. A gravação global permaneceu `false`.
- PR #753 integrada em `14d7573abfb4d8160c84e943ca26f36585c8ac71` após CI/CD `52960238349` e PG17 `52960238359` passarem em `c528eff49d10eb56df4267828c671b7bc2f2fce9`.
- A repetição GCS `52961145960` falhou no mesmo estágio de verificação da tombstone; restore A/B foi pulado e cleanup do fixture passou. A associação pela geração exata da #753 não resolveu o estado em runtime. PR #754 integrou flags sanitizadas, mas o run `52963204777` falhou dentro da listagem pós-exclusão antes de emiti-las; próximo delta separa os estágios da consulta ativa e soft-deleted.
- PR #755 integrou em `e5df2b2c7bcc4e273ad81e304f356625b614ac95` após CI/CD e PG17 verdes em `babe7a100ab80ad812a6456d00f6fd71239fcf27`. GCS `52965476317` repetiu a falha; o marcador voltou ao estágio genérico após as duas listagens, antes das flags. Delta em PR pendente valida formato e filtragem dos resultados com marcadores sanitizados.
- PR #756 integrou em `154879bd892e934b74111c9ac5e83353de4cc877`; CI/CD `52966645957` e PG17 `52966645955` passaram no head `6cc83c98dbf95190e439338253482189e1ebb7fe`. GCS `52967756078` ainda falhou após as listagens/filtros e antes dos flags; A/B foi pulado e o fixture removido. Novo delta marca avaliação da tombstone e emissão de diagnóstico.
- PR #757 integrou em `8314a070fb18415b891c6f6975d562e2f7e719b8` após os gates CI/CD e PG17 passarem no head `2f270f20fce5c2a2eea5faa27496d3144932b47d`. A prova final `52969110773` falhou em `assert-current-cleanup-result`; restore A/B foi pulado e o fixture descartável foi removido. Cleanup GCS segue **NÃO CERTIFICADO**.
- PR #758, com STATUS/governança/Roadmap/pacote finais, integrou em `be6eea74d1e5e22683d86126c8f00eacc378054b`, SHA final da main nesta sessão. Nenhum novo deploy foi executado; SHA implantado não foi revalidado nem alterado por esta sessão.
- Backup global C3 banco+objetos, backup individual conforme contrato, critérios restantes da #497, gate global de escrita e backup recuperável pré-atualização permanecem **NÃO COMPROVADOS** nesta janela. Nenhum deploy ou restore produtivo foi executado; SHA implantado atual não foi revalidado.
- Decisão final de release: **NO-GO**. Bloqueio crítico comprovado: a prova GCS integrada `52969110773` não confirmou o resultado pós-exclusão e não alcançou A/B. C3, backup individual conforme contrato, critérios finais #497 e gate OP74 permanecem sem prova nesta janela; gate global continua `false`. O checkout raiz dirty em `73433a65186826448fc8031218da5a6c1022ae4e` foi preservado; detalhes em [`OP78_ROLLOUT_EXECUTION_PACKET.md`](../infra/OP78_ROLLOUT_EXECUTION_PACKET.md).

## OP78-R — retomada e estado atualizado (2026-12-31)

- **Main:** `c1a2d0119895a8fe9ed67e2100da42948f3fe9cd`. PRs #760, #761, #763, #764 e #765 integradas com CI/CD e PG17 verdes nos heads exatos. PR #762 foi fechada como duplicata da #763.
- **GCS_STORAGE:** COMPROVADO na execução sintética `53010605615`: checksum/readback, metadata e CMEK passaram; fixture de 2.488 bytes; sem tocar banco de clientes ou bucket de imagens.
- **GCS_CLEANUP:** COMPROVADO em `53010605615`: ausência ativa e tombstone da geração exata confirmadas separadamente; soft delete observado em 604.800 segundos (sete dias). A política do bucket não foi alterada.
- **RESTORE_SELECTIVE:** COMPROVADO para fixture sintética PG17: tenant A retornou ao recovery point e o fingerprint do tenant B permaneceu igual; RLS A/B passou. Isso não certifica restore C3 completo nem uso de dados reais.
- **GLOBAL_BACKUP_GCS_WRITE_ENABLED:** `true`, após a aprovação da prova sintética GCS/A/B/cleanup; valor verificado pelo endpoint de variável do GitHub. A habilitação não comprova que um C3 global foi gerado.
- **BACKUP_GLOBAL / C3:** NÃO COMPROVADO nesta janela. O diagnóstico read-only `53015630106` ficou `AUDIT_UNAVAILABLE` em `DOCKER_DAEMON_TIMEOUT`; não entregou recibo atual, manifest de objetos ou backup recuperável.
- **BACKUP_TENANT:** NÃO COMPROVADO em produção. Implementação de agenda/retention e interfaces SUPER_ADMIN existem, mas falta recibo runtime por contrato/plano, recovery point GCS e execução verificada.
- **PREDEPLOY_BACKUP:** NÃO GERADO/VALIDADO. O caminho suportado é o gate C3 dentro do Blue-Green; não foi executado.
- **Produção / SHA implantado:** runtime identity read-only `53015157039` passou em 2026-12-31T18:15:10Z. Cor azul ativa, release commit `00f2bd98636c2812000d9803f950838731ddd51d`, imagem `sha256:b1f75a95d6a0c75c8344054b9d85ced262d28ceef6ed55e1c982ece9f027ec34`, container healthy, health local e externo 200. Nenhum deploy foi executado nesta retomada.
- **GO_RELEASE:** NO-GO. O checklist OP74 permanece pendente para responsável nominal de cutover, substituto de rollback, canal/janela/limite de decisão, correlacionamento C3 banco+objetos e cópia offsite, retenção aprovada e compatibilidade/procedimento de migrations. A autorização condicional Blue-Green anterior continua válida; esses campos operacionais não foram fornecidos.
- O checkout raiz continua em `73433a65186826448fc8031218da5a6c1022ae4e`, dirty e sem reset/merge. Worktrees e arquivos locais existentes foram preservados. Não houve restore destrutivo, mudança no bucket de imagens ou infraestrutura paga nova.

