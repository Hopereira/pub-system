# Auditoria  Permissoes de ADMIN e GERENTE

Data: 2026-07-18

Escopo: auditoria factual de documentos e codigo para decidir a politica do PR 416B1. Nenhuma implementacao, migration, mutacao, commit, push, PR ou deploy foi realizado.

## Cargos existentes

Fonte principal: `backend/src/modulos/funcionario/enums/cargo.enum.ts`.

| Cargo | Valor persistido | Observacao |
|---|---|---|
| SUPER_ADMIN | `SUPER_ADMIN` | Dono/operador do SaaS. Existe no enum de funcionario, mas atua fora do fluxo tenant normal via guards e rotas de suporte/admin global. |
| ADMIN | `ADMIN` | Administrador principal do tenant. No cadastro inicial, o primeiro usuario e criado como `ADMIN`. |
| GERENTE | `GERENTE` | Cargo gerencial operacional. Comentario do enum: relatorios, supervisao, sem configuracoes administrativas. |
| CAIXA | `CAIXA` | Cargo operacional. |
| GARCOM | `GARCOM` | Cargo operacional. |
| COZINHEIRO | `COZINHEIRO` | Cargo operacional. |
| COZINHA | `COZINHA` | Alias legado normalizado para `COZINHEIRO`. |
| BARTENDER | `BARTENDER` | Cargo operacional. |

`PRO_ADMIN`, `OWNER` e `TENANT_ADMIN` nao foram encontrados como cargos reais.

Existe uma lista `ROLES_GERENCIAIS = [SUPER_ADMIN, ADMIN, GERENTE]`, mas ela nao e uma politica central de autorizacao administrativa. A autorizacao real e feita principalmente por `@Roles(...)` nos controllers e pelo `RolesGuard`.

## Significado no dominio

Documentos e codigo convergem na regra geral:

| Cargo | Significado real |
|---|---|
| ADMIN | Dono/administrador total do tenant, responsavel por configuracoes estruturais, empresa, funcionarios, cardapio, mesas, assinatura e recursos administrativos. |
| GERENTE | Gestao operacional ampla: acompanha operacao, caixa, pedidos, comandas, auditoria e alguns relatorios. Nao e tratado como dono nem como administrador de configuracoes sensiveis. |
| SUPER_ADMIN | Administrador da plataforma/SaaS, com bypass em `RolesGuard` e rotas separadas para operacoes globais ou suporte. |

## Documentacao encontrada

| Documento | Regra sobre ADMIN | Regra sobre GERENTE | Confirmada no codigo? |
|---|---|---|---|
| `docs/current/PERMISSOES.md` | Administrador total do tenant. | Supervisao operacional, relatorios, pedidos e comandas; sem configuracoes administrativas. | Sim, como regra geral. Ha diferencas pontuais por modulo. |
| `docs/current/CAPABILITIES.md` | Todas as capacidades tenant-scoped administrativas principais. | Capacidades operacionais e de supervisao. | Parcialmente. O proprio documento marca o codigo como fonte da verdade e contem divergencia interna sobre `ambiente.view`. |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_3_AUDITORIA_GERENTE.md` | Usado como base para comparar ADMIN e GERENTE. | Identificou permissoes excessivas antigas de GERENTE. | Historico. Nao deve ser tratado como estado atual sem validar no codigo. |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_1_5_GERENTE_PRODUTO_MESA.md` | Manteve ADMIN para criacao/edicao de produto e mesa. | Removeu GERENTE de criacao/edicao de produto e mesa. | Sim, compatibilidade alta com controllers atuais. |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_1_AUDIT_SECURITY.md` | Pode acessar auditoria. | Pode acessar auditoria tenant. | Sim: `AuditController` usa `@Roles(Cargo.ADMIN, Cargo.GERENTE)`. |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_3_TEST_COVERAGE_CAPABILITIES.md` | Aponta lacunas de teste em empresa/config. | Aponta areas cobertas e lacunas. | Historico de cobertura, nao politica isolada. |
| `docs/2026-07-17-pr413-0-recipient-management-read-model.md` | Elegivel para todos os papeis de destinatario. | Elegivel para `BILLING_CONTACT`. | Sim na politica de elegibilidade de recipients. Nao define permissao para gerir. |
| `docs/2026-07-18-pr416-recipient-management-mutations-audit.md` | Nao aplicavel como ator tenant no estado atual. | Nao aplicavel como ator tenant no estado atual. | Sim: mutacoes atuais de recipients exigem Super Admin. |

Classificacao: `PERMISSOES.md` e `CAPABILITIES.md` sao as referencias vivas, mas a decisao deve seguir o codigo quando houver divergencia. Relatorios de sessao sao historicos/auditorias.

## Autorizacao backend

Politica central existente:

- `backend/src/auth/decorators/roles.decorator.ts`: decorator `@Roles(...cargos)`.
- `backend/src/auth/guards/roles.guard.ts`: valida cargo por correspondencia exata e permite bypass para `Cargo.SUPER_ADMIN`.
- `backend/src/common/tenant/guards/tenant.guard.ts`: valida isolamento tenant via JWT/TenantContext e permite bypass para Super Admin.

Nao ha helper unico do tipo `canManageTenantSettings`, `isTenantAdmin`, `canManageRecipients` ou hierarquia formal de permissoes por acao. A politica esta espalhada por `@Roles(...)` em controllers, com alguns helpers de sessao operacional.

Matriz de backend observada:

| Modulo/acao | ADMIN | GERENTE | Outros | Evidencia |
|---|---:|---:|---:|---|
| Funcionarios listar | sim | sim | nao | `FuncionarioController` `GET /funcionarios` com `@Roles(ADMIN, SUPER_ADMIN, GERENTE)`. |
| Funcionarios criar | sim | nao | nao | `POST /funcionarios` com `@Roles(ADMIN, SUPER_ADMIN)`. |
| Funcionarios alterar cargo/dados | sim | nao | nao | `PATCH /funcionarios/:id` com `@Roles(ADMIN, SUPER_ADMIN)`. |
| Funcionarios excluir/desativar | sim | nao | nao | `DELETE /funcionarios/:id` com `@Roles(ADMIN, SUPER_ADMIN)`. |
| Primeiro acesso | publico controlado | publico controlado | publico controlado | `registroPrimeiroAcesso` cria primeiro usuario como `Cargo.ADMIN`. |
| Empresa visualizar | sim | nao | nao | `EmpresaController` class-level `@Roles(Cargo.ADMIN)`. |
| Empresa alterar | sim | nao | nao | `EmpresaController` class-level `@Roles(Cargo.ADMIN)`. |
| Slug alterar | sim | nao | nao | `PATCH /empresa/slug` com `@Roles(Cargo.ADMIN)` e `RequireFeature(SLUG_URL)`. |
| Tenant settings/export/media | sim | nao | nao | `TenantSettingsController` class-level `@Roles(Cargo.ADMIN)`. |
| Ambientes listar/ver | sim | sim | varios operacionais | `AmbienteController` GETs incluem GERENTE e cargos operacionais. |
| Ambientes criar/alterar/excluir | sim | nao | nao | `AmbienteController` mutations com `@Roles(Cargo.ADMIN)`. |
| Mesas listar/mapa | sim | sim | alguns operacionais | `MesaController` GETs incluem GERENTE em rotas operacionais. |
| Mesas criar/alterar/excluir/posicoes | sim | nao | nao | `MesaController` mutations administrativas com `@Roles(Cargo.ADMIN)`. |
| Cardapio/produtos criar/alterar/excluir | sim | nao | nao | `ProdutoController` mutations administrativas com `@Roles(Cargo.ADMIN)`. |
| Caixa operar | sim | sim | CAIXA em varias rotas | `CaixaController` class-level inclui ADMIN, GERENTE, CAIXA. |
| Caixa historico/resumo/auditoria | sim | sim | em geral nao | Rotas especificas de `CaixaController` usam `@Roles(ADMIN, GERENTE)`. |
| Comandas/pedidos operacionais | sim | sim | varios operacionais | `ComandaController` e `PedidoController` usam GERENTE em rotas de gestao operacional. |
| Excluir pedido/comanda | sim | em geral nao | nao | Rotas destrutivas relevantes ficam em `ADMIN`. |
| Analytics operacionais | sim | sim | pontual | `AnalyticsController` inclui GERENTE em varios endpoints. |
| Relatorio geral de pedidos | sim | nao | nao/pontual | `PedidoAnalyticsController` `relatorio-geral` e ADMIN-only. |
| Auditoria tenant | sim | sim | nao | `AuditController` class-level `@Roles(ADMIN, GERENTE)`. |
| Assinatura/plano do tenant | sim | nao | nao | `PaymentController` checkout/subscription/cancel/transactions com `@Roles(Cargo.ADMIN)`. |
| Planos da plataforma | SUPER_ADMIN | nao | nao | `PlanController` com `@Roles(Cargo.SUPER_ADMIN)`. |
| Suporte tenant | autenticado | autenticado | autenticado | `SupportController` usa `JwtAuthGuard`, sem restricao por cargo nas rotas tenant. |
| Destinatarios atuais | SUPER_ADMIN | nao | nao | Controller atual em `/super-admin/.../recipients` com `SuperAdminGuard`; service tambem exige Super Admin. |

## Autorizacao frontend

Arquivos principais:

- `frontend/src/types/auth.ts`: `UserRole`, `hasRole`, `isGerencialRole`, `canSeeTenantAdminHelp`.
- `frontend/src/components/guards/RoleGuard.tsx`: guarda de rota no frontend, com bypass para Super Admin via `hasRole`.
- `frontend/src/components/layout/Sidebar.tsx`: menu principal.
- `frontend/src/components/layout/MobileMenu.tsx`: menu mobile.
- `frontend/src/types/funcionario.ts`: `getCargosDisponiveis`.

Tabela de telas e acoes:

| Tela/acao | ADMIN ve | GERENTE ve | Backend permite | Divergencia |
|---|---:|---:|---:|---|
| Dashboard tenant | sim | sim | sim para rotas operacionais/analytics selecionadas | Baixa. |
| Gestao de pedidos | sim | sim | sim em rotas operacionais | Baixa. |
| Mapa de mesas | sim | sim | sim para visualizacao | Baixa. |
| Configurar mapa/mesas | sim | aparece em alguns fluxos como GERENTE | mutations ADMIN-only | Media: frontend pode expor tela/acao que backend bloqueia. |
| Funcionarios | sim | nao | listar permitiria GERENTE; criar/editar/excluir nao | Media: frontend esconde listagem que backend permite. |
| Empresa | sim | nao | ADMIN-only | Baixa. |
| Slug e URL publica | sim | nao | ADMIN-only | Baixa. |
| Ambientes | sim | nao no menu admin | ver permitido a GERENTE; mutar ADMIN-only | Baixa/media conforme tela. |
| Cardapio | sim | nao para gestao | mutation ADMIN-only | Baixa. |
| Caixa historico | sim | sim | ADMIN+GERENTE | Baixa. |
| Relatorios gerais | sim | nao no menu principal | backend permite GERENTE em alguns analytics, nao em todos | Media: matriz granular backend nao aparece claramente no menu. |
| Meu Plano | sim | nao | ADMIN-only | Baixa. |
| Exportacao/Midias | sim | nao | ADMIN-only | Baixa. |
| Suporte | sim | sim | qualquer autenticado | Baixa, por desenho atual. |
| Ajuda/onboarding contextual | sim | sim em alguns steps | nem sempre coincide com backend/menu | Media: alguns steps parecem desatualizados. |
| Destinatarios | Super Admin read-only atual | nao localizado para tenant | backend atual Super Admin-only | Nao ha UI tenant mutavel ainda. |

Observacao: protecao frontend nao deve ser usada como autorizacao. As divergencias acima devem ser tratadas como UX/consistencia, nao como permissao real.

## Funcionarios

Backend:

- GERENTE pode listar e visualizar funcionarios.
- GERENTE nao pode criar funcionario.
- GERENTE nao pode editar funcionario.
- GERENTE nao pode alterar cargo.
- GERENTE nao pode excluir/desativar funcionario.
- ADMIN pode criar, editar, excluir e atribuir cargos tenant, exceto `SUPER_ADMIN`.
- Primeiro acesso cria usuario como `ADMIN`.

Frontend:

- `getCargosDisponiveis` retorna cargos tenant para ADMIN e SUPER_ADMIN.
- Para GERENTE, retorna lista vazia.
- Menu principal esconde "Funcionarios" de GERENTE, apesar de o backend permitir listagem/visualizacao.

Conclusao: funcionario e modulo sensivel. GERENTE tem leitura/supervisao, nao gestao de identidade/cargo.

## Empresa

Backend:

- `EmpresaController` usa `@Roles(Cargo.ADMIN)` no controller.
- Visualizar, criar/atualizar dados de empresa e alterar slug ficam restritos a ADMIN.
- `PATCH /empresa/slug` tambem exige feature `SLUG_URL`.

Frontend:

- Menu "Empresa" e "Slug e URL Publica" sao ADMIN-only.

Conclusao: configuracoes estruturais do tenant sao ADMIN-only.

## Financeiro

Backend:

- Operacao de caixa e historico operacional permitem ADMIN+GERENTE em varias rotas.
- `CaixaService` trata ADMIN e GERENTE como cargos sem exigencia de turno operacional.
- Assinatura, checkout, cancelamento e transacoes SaaS do tenant ficam em ADMIN-only.
- Planos da plataforma sao SUPER_ADMIN-only.

Frontend:

- Caixa e gestao operacional aparecem para ADMIN+GERENTE.
- "Meu Plano" aparece para ADMIN.

Conclusao: GERENTE possui autonomia financeira operacional do estabelecimento, mas nao administra cobranca/assinatura do SaaS.

## Configuracoes

Backend:

- Configuracoes de empresa, slug, tenant settings, exportacao e midias sao ADMIN-only.
- Criacao/edicao estrutural de mesas, ambientes, produtos, eventos e paginas de evento e majoritariamente ADMIN-only.

Frontend:

- Menus administrativos estruturais sao ADMIN-only.
- Ha pontos de ajuda/tela onde GERENTE aparece como publico previsto, mas o backend continua ADMIN-only.

Conclusao: a politica real separa gestao operacional de configuracao estrutural.

## Seguranca

Backend:

- Auditoria tenant pode ser lida por ADMIN+GERENTE.
- Alteracoes de usuarios/cargos sao ADMIN-only.
- Alteracoes de empresa/slug/settings sao ADMIN-only.
- Destinatarios atuais exigem SUPER_ADMIN.

Frontend:

- O menu nao torna GERENTE administrador de seguranca.
- Suporte e algumas telas operacionais sao compartilhadas.

Conclusao: GERENTE pode supervisionar evidencias e operacao, mas nao recebeu permissao estrutural de seguranca.

## Gestao de destinatarios

Estado atual:

- Mutacoes atuais ficam em controller Super Admin, com `SuperAdminGuard` e `SkipTenantGuard`.
- O service transacional de recipients possui validacao explicita de Super Admin.
- Elegibilidade para ser destinatario ja diferencia papeis:
  - `PRIMARY_OWNER`: somente funcionario `ADMIN`;
  - `SECURITY_CONTACT`: somente funcionario `ADMIN`;
  - `BILLING_CONTACT`: funcionario `ADMIN` ou `GERENTE`.

Correcao pre-commit em 2026-07-18: a regra de produto foi revisada e confirmou que gestao de destinatarios nao e uma excecao estrutural reservada ao dono. A conclusao anterior de leitura-only para GERENTE fica substituida para este modulo.

Matriz revisada para PR 416B1:

| Operacao | ADMIN | GERENTE | Justificativa baseada no codigo |
|---|---:|---:|---|
| Visualizar responsaveis | sim | sim | GERENTE ja pode visualizar auditoria, funcionarios e dados operacionais; leitura permanece tenant-scoped. |
| Adicionar billing contact | sim | sim | Gestao de destinatarios foi classificada como rotina administrativa/operacional; elegibilidade continua no backend. |
| Adicionar security contact | sim | sim | Permissao de gerenciamento e separada da elegibilidade do destinatario; candidato SECURITY continua filtrado pelo dominio. |
| Transferir primary owner | sim | sim | Produto confirmou que recipients nao entram nas excecoes estruturais do GERENTE. |
| Revogar primary owner | sim | sim | Permitido para ADMIN e GERENTE no proprio tenant; historico, timeline, lock e auditoria preservam rastreabilidade. |
| Revogar billing/security | sim | sim | Permitido para ADMIN e GERENTE no proprio tenant; demais cargos seguem bloqueados. |

Politica reutilizavel: tenant-scoped ADMIN+GERENTE para gestao de destinatarios, com `tenantId` vindo do contexto autenticado. As excecoes estruturais do GERENTE continuam em Empresa, slug/URL publica, exportacao, planos e criacao de ambientes.

Recipient management entitlement: not currently defined.

## Duplicacoes

Padroes repetidos encontrados:

- `@Roles(Cargo.ADMIN, Cargo.GERENTE)` aparece em controllers operacionais, auditoria e analytics.
- `@Roles(Cargo.ADMIN)` aparece em empresa, slug, tenant settings, assinatura e mutacoes estruturais.
- Frontend repete listas de cargos em menu, guards, paginas e steps de ajuda.
- `hasRole` centraliza parte da comparacao no frontend, mas a matriz de menu ainda e declarativa e espalhada.
- Backend nao possui helper semantico central para "pode gerir configuracoes do tenant".

## Divergencias

| Severidade | Divergencia | Impacto |
|---|---|---|
| Media | Frontend esconde Funcionarios de GERENTE, mas backend permite listar/ver. | UX menor que a permissao real; nao e falha de seguranca. |
| Media | Algumas telas/ajudas citam GERENTE para configuracoes de mapa/eventos/paginas, enquanto backend mantem mutations ADMIN-only. | Pode gerar 403 ou instrucao incorreta ao usuario. |
| Media | Relatorios/analytics: backend permite GERENTE em varias rotas, frontend concentra menu de relatorios em ADMIN. | Permissao real mais granular que UI. |
| Baixa | `CAPABILITIES.md` tem divergencia interna sobre `ambiente.view` para GERENTE. | Documento precisa ajuste futuro, mas codigo e fonte da verdade. |
| Baixa | `ROLES_GERENCIAIS` agrupa ADMIN e GERENTE, mas nao representa permissao administrativa. | Risco de reuso indevido em novas features. |

## Riscos

| Risco | Classificacao | Observacao |
|---|---|---|
| Reutilizar lista ampla de cargos para recipients mutaveis | ALTO | Deve permanecer limitado a ADMIN e GERENTE, sem cargos operacionais. |
| Tratar elegibilidade como autorizacao | ALTO | GERENTE pode gerir assignments, mas isso nao torna GERENTE elegivel para `PRIMARY_OWNER` ou `SECURITY_CONTACT`. |
| Tenant admin manipular `tenantId` no payload | CRITICO | PR 416B1 deve obter tenant do contexto autenticado, nao do cliente. |
| Duplicar regras entre controllers Super Admin e tenant | ALTO | Pode criar divergencia de auditoria, idempotencia e elegibilidade. |
| UI mostrar acoes que backend bloqueia | MEDIO | Gera erro e confusao, mas backend preserva seguranca. |
| UI esconder acao que backend permite | MEDIO | Politica fica invisivel e dificil de auditar. |
| Confundir elegibilidade de destinatario com permissao de gerenciamento | ALTO | GERENTE pode gerir assignments, mas a elegibilidade de cada papel continua definida pelo backend. |

## Politica real atual

ADMIN: dono/admin tenant com controle administrativo estrutural.

GERENTE: gestor operacional com ampla visibilidade e execucao da operacao, incluindo caixa, comandas, pedidos, auditoria e alguns analytics. Nao possui permissao real para usuarios/cargos, empresa, slug, assinatura, tenant settings ou configuracoes estruturais.

Diferença principal: ADMIN altera estrutura, propriedade e configuracoes sensiveis; GERENTE supervisiona e opera o negocio.

Acoes exclusivas de ADMIN no tenant: gerir funcionarios/cargos, empresa, slug, tenant settings, assinatura/plano, produtos/mesas/ambientes/eventos em modo estrutural.

Acoes compartilhadas: operacao de caixa, pedidos/comandas, dashboards operacionais, auditoria e algumas leituras.

Acoes inconsistentes: visibilidade de funcionarios e relatorios entre backend e frontend; steps de ajuda com GERENTE em areas que backend bloqueia.

## Politica recomendada

Recomendacao revisada apos decisao de produto em 2026-07-18: Opcao C limitada ao proprio tenant e aos cargos ADMIN+GERENTE.

- ADMIN visualiza e altera recipients do proprio tenant.
- GERENTE visualiza e altera recipients do proprio tenant.
- Demais cargos nao acessam o modulo.
- GERENTE pode continuar elegivel para ser `BILLING_CONTACT`, porque isso ja existe na politica de recipients.
- GERENTE nao se torna elegivel para `PRIMARY_OWNER` ou `SECURITY_CONTACT`; elegibilidade segue no dominio.

Justificativa: a regra de produto confirmou que destinatarios pertencem a gestao administrativa/operacional do tenant, nao as excecoes estruturais reservadas ao dono. As restricoes do GERENTE continuam aplicadas nos modulos de Empresa, slug/URL publica, exportacao, planos e criacao de ambientes, por cargos, features, entitlements e regras de dominio ja existentes.

## Impacto no PR 416B1

Para PR 416B1, a politica deve evitar matriz paralela:

- Controller tenant-scoped novo ou equivalente deve usar autorizacao tenant `ADMIN` e `GERENTE` para leitura e mutacoes.
- Leitura tenant deve aceitar `ADMIN` e `GERENTE`.
- `tenantId` do tenant admin deve vir do TenantContext/JWT, nunca do payload ou query.
- Super Admin deve continuar com controller separado e tenant-alvo explicito.
- Service de dominio compartilhado deve receber actor, tenant resolvido, origem/contexto e preservar idempotencia, locks, timeline e auditoria.
- O service compartilhado nao deve depender de rota `/super-admin`, request HTTP ou `SkipTenantGuard`.

## Fora de escopo

Nao foi implementado:

- alteracao de enum;
- novo cargo;
- guard;
- controller;
- frontend;
- menu;
- recipients;
- migration;
- teste mutavel em producao;
- commit;
- push;
- PR;
- deploy.
