# Relatorio Sprint 1 - Personas, Permissoes e Fluxos

Data: 2026-06-19  
Escopo: auditoria e plano. Nenhuma correcao de codigo, migration, remocao ou alteracao de permissao foi executada.

## Regra operacional aplicada

Ordem obrigatoria registrada nos workflows:

1. Primeiro audita.
2. Depois decide.
3. Depois mede impacto.
4. Depois altera.
5. Depois valida regressao.
6. Depois deploy.

Esta sessao executa apenas auditoria, decisao ja aprovada, medicao de impacto e plano. As fases de alterar, validar regressao e deploy ficam para tasks futuras.

## 1. Estado atual

### Personas oficiais encontradas

| Persona | Estado no codigo | Observacao |
| --- | --- | --- |
| SUPER_ADMIN | Existe como cargo global/plataforma | Nao deve pertencer a tenant; fluxo dedicado usa `tenantId/null`. |
| ADMIN | Existe como administrador do tenant | Controla configuracoes, funcionarios, mesas, cardapio e gestao. |
| GERENTE | Existe como supervisor operacional | Frontend tende a esconder configuracoes admin, mas backend ainda permite editar mesas/produtos. |
| CAIXA | Existe como operacional financeiro | Acesso a caixa, comandas e suporte. |
| GARCOM | Existe como operacional de atendimento | Acesso a pedidos/comandas/mapa e suporte. |
| COZINHEIRO | Existe como preparo | Acesso a filas/painel operacional por ambiente. |
| COZINHA | Alias legado de preparo | Normalizado para COZINHEIRO em alguns pontos; ainda aparece em menus/docs/codigo. |
| BARTENDER | Existe como preparo | Reutiliza fluxo de COZINHEIRO/COZINHA por ambiente/fila/produtos. |
| CLIENTE_QR | Fluxo publico/cliente | Fora do foco de permissao de funcionarios, mas documentado como persona de uso. |

### Arquivos auditados

Principais fontes:

| Area | Arquivos |
| --- | --- |
| Regras | `.devin/workflows/protocolo.md`, `.devin/workflows/regra-de-ouro.md` |
| Personas/docs | `docs/personas/personas-e-casos-de-uso.md`, `docs/personas/auditoria-personas-e-casos-de-uso.md` |
| Docs atuais | `docs/current/PERMISSOES.md`, `docs/current/SEGURANCA.md`, `docs/current/ARQUITETURA.md`, `docs/current/API.md`, `docs/testing/e2e-personas.md` |
| Backend roles | `backend/src/modulos/funcionario/enums/cargo.enum.ts`, controllers de mesa/produto/funcionario/support/pedido/turno/caixa |
| Frontend menus | `frontend/src/components/layout/Sidebar.tsx`, `frontend/src/components/layout/MobileMenu.tsx`, `frontend/src/components/mobile/TabBar.tsx`, `frontend/src/app/t/[slug]/layout.tsx` |
| Frontend guards | `frontend/src/components/guards/RoleGuard.tsx`, `frontend/src/components/auth/AuthGuard.tsx`, `frontend/src/proxy.ts` |
| Frontend paginas | paginas de admin mesas/cardapio, operacional mesas, suporte, preparo |
| E2E/seeds | `frontend/e2e/helpers/personas.ts`, `frontend/e2e/specs/support.spec.ts`, `backend/scripts/seed-e2e.ts` |

## 2. Divergencias reais

### Mapa de impacto por decisao

| Decisao | Backend | Frontend | Docs | E2E | Seeds | Risco |
| --- | --- | --- | --- | --- | --- | --- |
| GERENTE nao edita mesas | Divergente: `POST /mesas` e `PATCH /mesas/:id` aceitam GERENTE | Parcial: menus escondem admin mesas, mas TabBar aponta GERENTE para `/dashboard/admin/mesas`; pagina admin nao tem `RoleGuard` local | Divergente em `PERMISSOES.md` | Sem cobertura especifica GERENTE | Sem GERENTE | Alto |
| GERENTE nao edita produtos | Divergente: `POST /produtos` e `PATCH /produtos/:id` aceitam GERENTE | Parcial: menus escondem cardapio admin; pagina admin/cardapio nao tem `RoleGuard` local | Divergente em `PERMISSOES.md`; `API.md` tambem parece desatualizado | Sem cobertura especifica GERENTE | Sem GERENTE | Alto |
| SUPER_ADMIN nunca criado por funcionarios | Parcial: `create()` bloqueia SUPER_ADMIN; `registro` forca ADMIN; mas `update()` nao tem bloqueio explicito contra cargo SUPER_ADMIN | UI de criacao nao lista SUPER_ADMIN; tipos/comentarios ainda tratam SUPER_ADMIN como cargo atribuivel por plataforma | Divergente em `PERMISSOES.md`; `SEGURANCA.md` alinha create; `API.md` precisa esclarecer setup-only | Cobertura backend create existe; update/promocao precisa teste | Seed E2E cria SUPER_ADMIN fora do modulo funcionarios | Alto |
| Todos funcionarios autenticados abrem suporte | Alinhado: controller tenant de suporte usa `JwtAuthGuard` sem `RolesGuard` | Alinhado em Sidebar/MobileMenu e pagina `/dashboard/suporte` | Incompleto/desatualizado em docs de persona/E2E | Support spec cobre Admin e Super Admin, nao todos os cargos | Sem GERENTE/BARTENDER | Medio |
| BARTENDER = subtipo de preparo | Alinhado conceitualmente: incluido em roles de preparo e operacionais | Alinhado: redireciona e usa painel operacional como COZINHEIRO | Parcial: docs antigas nao detalham diferenca ambiente/fila/produto; E2E omite | Sem helper/teste BARTENDER | Sem BARTENDER | Medio |

### GERENTE

Rotas que hoje permitem GERENTE editar produto:

| Rota | Arquivo | Estado | Classificacao |
| --- | --- | --- | --- |
| `POST /produtos` | `backend/src/modulos/produto/produto.controller.ts` | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` | Divergente |
| `PATCH /produtos/:id` | `backend/src/modulos/produto/produto.controller.ts` | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` | Divergente |
| `DELETE /produtos/:id` | `backend/src/modulos/produto/produto.controller.ts` | ADMIN only | Alinhado |
| `GET /produtos` | `backend/src/modulos/produto/produto.controller.ts` | autenticado sem `RolesGuard` | Alinhado se leitura operacional for permitida |

Rotas que hoje permitem GERENTE editar mesa:

| Rota | Arquivo | Estado | Classificacao |
| --- | --- | --- | --- |
| `POST /mesas` | `backend/src/modulos/mesa/mesa.controller.ts` | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` | Divergente |
| `PATCH /mesas/:id` | `backend/src/modulos/mesa/mesa.controller.ts` | `@Roles(Cargo.ADMIN, Cargo.GERENTE)` | Divergente |
| `DELETE /mesas/:id` | `backend/src/modulos/mesa/mesa.controller.ts` | ADMIN only | Alinhado |
| `PUT /mesas/:id/posicao` | `backend/src/modulos/mesa/mesa.controller.ts` | ADMIN only | Alinhado |
| `PUT /mesas/posicoes/batch` | `backend/src/modulos/mesa/mesa.controller.ts` | ADMIN only | Alinhado |
| `GET /mesas/mapa/visualizar` | `backend/src/modulos/mesa/mesa.controller.ts` | ADMIN/GERENTE/GARCOM/CAIXA | Alinhado para leitura operacional |

Telas que aparecem para GERENTE:

| Tela/link | Origem | Estado |
| --- | --- | --- |
| Dashboard | Sidebar/MobileMenu | Alinhado |
| Gestao de pedidos | Sidebar/MobileMenu | Alinhado |
| Mapa de mesas operacional | Sidebar/MobileMenu | Alinhado |
| Area/terminal/gestao caixa | Sidebar/MobileMenu | Alinhado como supervisao/operacao |
| Suporte | Sidebar/MobileMenu | Alinhado |
| Perfil | Sidebar/MobileMenu | Alinhado |
| Gerir Mesas admin | Sidebar/MobileMenu escondem; TabBar mobile inclui `Gestao` para ADMIN/GERENTE em `/dashboard/admin/mesas` | Divergente/risco |
| Gerir Cardapio admin | Sidebar/MobileMenu escondem; pagina direta existe sem `RoleGuard` local | Risco |
| Configurar layout mapa | `/dashboard/mapa/configurar` aceita ADMIN/GERENTE | Divergente se configurar layout for considerado editar mesas/ambiente visual |

Guard/feature gate:

| Local | Estado |
| --- | --- |
| `RoleGuard` | Funciona quando aplicado, mas nao e aplicado nas paginas admin de mesas/cardapio auditadas. |
| `AuthGuard` | Verifica autenticacao e limita apenas CAIXA em algumas rotas; nao bloqueia GERENTE em `/dashboard/admin/*`. |
| `proxy.ts` | Protege `/dashboard` por existencia de cookie; nao faz RBAC por rota admin. |
| `Sidebar/MobileMenu` | Filtram menu por cargo, mas nao sao barreira de seguranca. |
| Backend | E a barreira efetiva; hoje permite GERENTE criar/editar mesas/produtos. |

Conclusao GERENTE: decisao aprovada esta divergente no backend e parcialmente divergente no frontend mobile/rotas diretas. O sistema depende demais de menu como filtro visual.

### SUPER_ADMIN

Fluxos encontrados:

| Fluxo | Arquivo | Estado | Classificacao |
| --- | --- | --- | --- |
| Criar funcionario | `FuncionarioService.create()` | Bloqueia `cargo === SUPER_ADMIN` | Correto |
| Primeiro acesso | `registroPrimeiroAcesso()` | Forca `Cargo.ADMIN` | Correto |
| Listar funcionarios | `findAll()` | Filtra SUPER_ADMIN | Correto |
| Login Super Admin | `findSuperAdminByEmail()` | Busca `tenant_id IS NULL` e cargo SUPER_ADMIN | Correto |
| Setup dedicado | `auth/create-super-admin.controller.ts` | Setup com `ENABLE_SETUP` e `SETUP_TOKEN`; fora do modulo funcionarios | Correto com risco operacional se habilitado indevidamente |
| Migration/bootstrap | `1745700000000-CreateSuperAdminIfMissing.ts`, `onModuleInit()` | Migration corrige/cria SUPER_ADMIN global; `onModuleInit()` cria ADMIN tenant | Correto |
| Seed E2E | `backend/scripts/seed-e2e.ts` | Cria SUPER_ADMIN `tenantId: null` para teste | Correto como seed |
| Update funcionario | `FuncionarioService.update()` | Nao foi encontrado bloqueio explicito contra `cargo: SUPER_ADMIN` | Risco |

Respostas:

| Pergunta | Resposta |
| --- | --- |
| Existe fluxo capaz de criar SUPER_ADMIN pelo modulo funcionarios? | Criacao direta esta bloqueada em `create()`; primeiro acesso forca ADMIN. |
| Existe fluxo capaz de promover ADMIN para SUPER_ADMIN? | Ha risco: `PATCH /funcionarios/:id` aceita `UpdateFuncionarioDto`, e `update()` nao bloqueia explicitamente `cargo: SUPER_ADMIN`. UI nao oferece SUPER_ADMIN, mas API deve ser validada/testada. |
| Existe documentacao contraditoria? | Sim. `docs/current/PERMISSOES.md` diz que SUPER_ADMIN pode criar/promover qualquer role. `docs/current/API.md` trata `/setup/super-admin` como rota publica a remover em prod, enquanto `SEGURANCA.md` ja documenta protecao por env/token. |

Conclusao SUPER_ADMIN: criacao por funcionarios esta majoritariamente protegida, mas promocao via update e documentacao antiga precisam ser tratados antes de qualquer deploy de consolidacao.

### SUPORTE

Quem realmente pode abrir ticket:

| Persona | Backend tenant support | Sidebar/MobileMenu | E2E |
| --- | --- | --- | --- |
| ADMIN | Pode | Aparece | Parcial |
| GERENTE | Pode | Aparece | Nao coberto |
| CAIXA | Pode | Aparece | Nao coberto |
| GARCOM | Pode | Aparece | Nao coberto |
| COZINHEIRO | Pode | Aparece | Nao coberto |
| COZINHA | Pode | Aparece | Nao coberto |
| BARTENDER | Pode | Aparece | Nao coberto |
| SUPER_ADMIN | Usa central propria `/super-admin/support` | Aparece em menu Super Admin | Parcial |

Classificacao: codigo correto, documentacao/testes incompletos. A regra "todos funcionarios autenticados podem abrir ticket" esta implementada no backend por ausencia de `RolesGuard` no controller tenant de suporte, e no frontend pelos menus. O gap principal e cobertura.

### BARTENDER

Estado atual:

| Item | Estado | Classificacao |
| --- | --- | --- |
| Enum | `Cargo.BARTENDER` existe | Alinhado |
| Roles operacionais | `ROLES_OPERACIONAIS` inclui BARTENDER | Alinhado |
| Roles preparo | `ROLES_PREPARO` inclui BARTENDER | Alinhado |
| Login/dashboard | Redireciona como COZINHEIRO/COZINHA para ambiente operacional | Alinhado |
| Sidebar/MobileMenu | Inclui BARTENDER nos links de preparo e suporte | Alinhado |
| Painel operacional | Usa mesmo componente/fila por `ambienteId` | Alinhado |
| E2E/seed | Nao ha BARTENDER em helpers/seed/cobertura | Divergente |
| Docs | Descrevem alto nivel, mas nao consolidam como subtipo de preparo com diferenca por ambiente/fila/produto | Parcial |

Resposta: hoje BARTENDER nao possui comportamento proprio relevante; reutiliza o fluxo de preparo de COZINHEIRO/COZINHA. A diferenca real e o ambiente operacional associado e os produtos roteados para esse ambiente.

## 3. Codigo legado encontrado

| Arquivo | Motivo | Pode remover agora? | Risco |
| --- | --- | --- | --- |
| `backend/src/modulos/funcionario/enums/cargo.enum.ts` | `COZINHA` e alias legado de `COZINHEIRO` | Nao | Alto: pode existir registro legado no banco/JWT |
| `frontend/src/types/funcionario.ts` | Comentario diz SUPER_ADMIN pode criar qualquer cargo, mas retorno nao inclui SUPER_ADMIN | Nao | Medio: documentacao de codigo induz erro |
| `frontend/src/components/funcionarios/FuncionarioDetailsDrawer.tsx` | Lista de cargos omite GERENTE/COZINHA e nao usa fonte central `getCargosDisponiveis` | Nao | Medio: edicao de cargo inconsistente |
| `frontend/src/components/mobile/TabBar.tsx` | Usa tabs ADMIN/GERENTE e aponta GERENTE para `/dashboard/admin/mesas` | Nao | Alto: expõe rota divergente |
| `frontend/src/app/t/[slug]/layout.tsx` | Layout paralelo de tenant tem menu proprio e omite BARTENDER em alguns links de perfil/preparo antigos | Nao | Medio: divergencia entre layouts |
| `docs/current/ARQUITETURA.md` | Afirma que GERENTE nao e usado em `@Roles()`, falso no codigo atual | Nao | Medio: decisao baseada em doc errada |
| `docs/current/PERMISSOES.md` | Permite GERENTE editar mesa/produto e SUPER_ADMIN criar/promover qualquer role | Nao | Alto: contradiz decisoes aprovadas |
| `docs/current/API.md` | Descreve `/setup/super-admin` como rota publica/remover em prod e permissoes antigas de produtos/mesas | Nao | Medio |
| `docs/testing/e2e-personas.md` | Nao cobre GERENTE/BARTENDER e registra cliente QR pendente | Nao | Medio |

## 4. Impactos

### Se remover GERENTE de editar produtos

| Area | Impacto esperado |
| --- | --- |
| Backend | Alterar roles de `POST /produtos` e `PATCH /produtos/:id` para ADMIN only. |
| Frontend | Se GERENTE acessar `/dashboard/admin/cardapio` direto, chamadas de create/update passam a retornar 403. Ideal bloquear pagina antes. |
| Menus | Sidebar/MobileMenu ja escondem cardapio admin para GERENTE. |
| Testes | Adicionar E2E/API: GERENTE nao cria/edita produto, ADMIN continua criando/editando. |
| Risco | Fluxo operacional que usava GERENTE como substituto de ADMIN perde capacidade. Se existirem clientes usando isso, vira mudanca comportamental deliberada. |

### Se remover GERENTE de editar mesas

| Area | Impacto esperado |
| --- | --- |
| Backend | Alterar roles de `POST /mesas` e `PATCH /mesas/:id` para ADMIN only. Avaliar tambem `/dashboard/mapa/configurar` e endpoints de layout. |
| Frontend | `/dashboard/admin/mesas` chama create/update e passaria a 403 para GERENTE; TabBar precisa parar de levar GERENTE para essa pagina. |
| Menus | Sidebar/MobileMenu ja escondem "Gerir Mesas"; TabBar diverge. |
| Testes | Adicionar E2E/API: GERENTE acessa mapa operacional, mas nao cria/edita mesa. ADMIN continua. |
| Risco | Configuracao de layout de mesas para GERENTE pode ser interpretada como edicao; precisa decisao fina. |

### Se consolidar BARTENDER = COZINHEIRO

| Area | Impacto esperado |
| --- | --- |
| Backend | Manter BARTENDER nas roles de preparo e operacionais; evitar controller/servico separado. |
| Frontend | Manter redirecionamento para `/dashboard/operacional/:ambienteId`; ajustar textos/docs para "preparo". |
| E2E | Criar seed/helper BARTENDER e validar fila por ambiente de bar. |
| Risco | Baixo se for consolidacao documental/teste; medio se remover cargo ou alias. |

### Se limpar documentacao antiga

| Doc | Impacto |
| --- | --- |
| `docs/current/PERMISSOES.md` | Atualizar matriz oficial de permissoes; alto valor, baixo risco tecnico. |
| `docs/current/ARQUITETURA.md` | Corrigir uso real de GERENTE em controllers. |
| `docs/current/API.md` | Corrigir permissoes de produtos/mesas e semantica de `/setup/super-admin`. |
| `docs/testing/e2e-personas.md` | Incluir GERENTE/BARTENDER e matriz de suporte. |
| ADRs | Criar/atualizar ADR de SUPER_ADMIN plataforma vs funcionarios tenant e ADR de GERENTE supervisor operacional. |

## 5. Riscos

| Risco | Severidade | Evidencia | Mitigacao futura |
| --- | --- | --- | --- |
| GERENTE consegue criar/editar produtos via API | Alta | `produto.controller.ts` aceita GERENTE em POST/PATCH | Remover GERENTE dos roles e cobrir com teste negativo |
| GERENTE consegue criar/editar mesas via API | Alta | `mesa.controller.ts` aceita GERENTE em POST/PATCH | Remover GERENTE dos roles e cobrir com teste negativo |
| Rota admin acessivel direto por GERENTE | Alta | `AuthGuard` nao faz RBAC admin; paginas admin mesas/cardapio sem `RoleGuard` local | Aplicar guarda local ou layout admin guard |
| Promocao para SUPER_ADMIN via update | Alta | `FuncionarioService.update()` nao bloqueia cargo SUPER_ADMIN explicitamente | Adicionar regra anti-elevacao e teste |
| Docs contraditorias induzem implementacao errada | Alta | `PERMISSOES.md` e `ARQUITETURA.md` divergem do codigo/decisao | Atualizar docs apos aprovacao do plano |
| Suporte sem cobertura por cargo | Media | E2E testa Admin/Super Admin, nao todos funcionarios | Criar matriz E2E de abertura de ticket |
| BARTENDER sem seed/cobertura | Media | Helpers/seed nao incluem BARTENDER | Adicionar seed/helper/teste de fila por ambiente |
| COZINHA legado removido cedo | Alta | Alias ainda usado em frontend/backend/docs | Manter ate migration/limpeza planejada |

## 6. Plano cirurgico

### Etapa 1 - Baixo risco

Objetivo: alinhar documentacao, testes planejados e rotas visuais sem alterar regra backend critica ainda.

| Item | Arquivos afetados | Testes necessarios | Regressao possivel | Rollback |
| --- | --- | --- | --- | --- |
| Atualizar docs oficiais de permissoes/personas | `docs/current/PERMISSOES.md`, `docs/current/ARQUITETURA.md`, `docs/current/API.md`, `docs/testing/e2e-personas.md` | Revisao documental | Baixa: docs podem expor divergencia antes do fix | Reverter docs |
| Registrar ADR SUPER_ADMIN plataforma | `docs/adr/*` ou pasta equivalente | Revisao | Baixa | Reverter ADR |
| Corrigir TabBar para nao enviar GERENTE a admin mesas | `frontend/src/components/mobile/TabBar.tsx` | E2E mobile/nav manual | Media: mudanca UX mobile para GERENTE | Reverter componente |
| Padronizar comentario/tipos de cargos | `frontend/src/types/funcionario.ts` | Typecheck | Baixa | Reverter |

### Etapa 2 - Medio risco

Objetivo: bloquear superficies frontend e ampliar cobertura.

| Item | Arquivos afetados | Testes necessarios | Regressao possivel | Rollback |
| --- | --- | --- | --- | --- |
| Adicionar guard admin nas paginas `/dashboard/admin/*` criticas | paginas admin ou layout admin dedicado | E2E ADMIN acessa, GERENTE bloqueado | Medio: alguma tela admin pode depender de acesso GERENTE | Remover guard |
| Unificar lista de cargos de formulario/drawer | `FuncionarioFormDialog`, `FuncionarioDetailsDrawer`, tipos | Unit/typecheck/E2E funcionario | Medio: edicao de cargos pode mudar | Reverter componentes |
| Criar seed/helper GERENTE e BARTENDER | `backend/scripts/seed-e2e.ts`, `frontend/e2e/helpers/personas.ts` | E2E login personas | Baixo | Reverter seed/helper |
| E2E suporte por cargo | `frontend/e2e/specs/support.spec.ts` | E2E suporte | Baixo/medio por tempo de suite | Reverter spec |

### Etapa 3 - Alto risco

Objetivo: alterar permissao real backend.

| Item | Arquivos afetados | Testes necessarios | Regressao possivel | Rollback |
| --- | --- | --- | --- | --- |
| Remover GERENTE de create/update produto | `backend/src/modulos/produto/produto.controller.ts` | API/E2E: ADMIN 201/200, GERENTE 403 | Alto: tenants que usam gerente como editor perdem fluxo | Repor GERENTE nos roles |
| Remover GERENTE de create/update mesa | `backend/src/modulos/mesa/mesa.controller.ts` | API/E2E: ADMIN 201/200, GERENTE 403; mapa leitura ok | Alto: operacao que usava gerente para ajuste de mesas quebra | Repor GERENTE nos roles |
| Bloquear update para SUPER_ADMIN no modulo funcionarios | `backend/src/modulos/funcionario/funcionario.service.ts` e talvez DTO/Controller | Unit/API: update cargo SUPER_ADMIN 403; update cargos comuns ok | Alto: se algum fluxo interno legitimo dependia disso, precisa migrar para setup/plataforma | Reverter regra ou criar fluxo plataforma |
| Validar regressao completa | suites backend/frontend/e2e | Unit, integration, E2E personas | N/A | N/A |

## 7. Recomendacao final

Nao executar alteracao de permissao diretamente em producao nesta sprint sem antes criar cobertura minima para GERENTE, SUPER_ADMIN update, suporte por cargo e BARTENDER.

Ordem recomendada:

1. Atualizar docs oficiais e ADRs para refletir as decisoes aprovadas.
2. Criar seeds/helpers E2E para GERENTE e BARTENDER.
3. Adicionar testes negativos de GERENTE em produtos/mesas e teste anti-promocao SUPER_ADMIN.
4. Blindar paginas admin no frontend com guard real, nao apenas menu.
5. Remover GERENTE dos roles backend de create/update em produtos e mesas.
6. Bloquear explicitamente `SUPER_ADMIN` em update do modulo funcionarios.
7. Rodar regressao backend/frontend/E2E antes de deploy.

Conclusao: a regra de negocio aprovada esta clara, mas o codigo atual ainda nao esta alinhado. As divergencias mais criticas sao backend permitindo GERENTE editar mesas/produtos e risco de update para SUPER_ADMIN. Suporte esta funcionalmente alinhado, porem subtestado. BARTENDER ja opera como preparo, mas precisa seed, E2E e documentacao consolidada.
