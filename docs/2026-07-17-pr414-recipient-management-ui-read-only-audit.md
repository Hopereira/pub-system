# Auditoria — Recipient Management UI read-only

## Inventário existente

- O backend já expõe `GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state` e delega o estado ao serviço de destinatários.
- O detalhe de um tenant já é aberto por `frontend/src/components/super-admin/TenantDetailsModal.tsx`, a partir do dashboard Super Admin.
- O frontend já usa `frontend/src/services/api.ts` como cliente autenticado via BFF `/api/proxy`, com retry seguro para `GET` e tratamento central de 401/403/5xx.

## Componentes reutilizáveis

- `Card`, `Badge`, `Button`, `Skeleton`, `AlertDialog` e os ícones `lucide-react`.
- Estrutura e estados do `TenantDetailsModal` para tenant selecionado, carregamento, erro e recarregamento.
- `TenantDetailsModal` já contém a área contextual correta para informações de um tenant; não há razão para criar rota ou modal novo.

## Serviços, hooks e contratos reutilizáveis

- `superAdminService` em `frontend/src/services/superAdminService.ts` é o ponto único de chamadas Super Admin.
- `api` em `frontend/src/services/api.ts` já centraliza autenticação, proxy, serialização e retry de GET.
- `TenantSummary` e o `tenant.id` do modal já representam a seleção corrente; nenhum UUID será introduzido.

## Rotas e navegação existentes

- A navegação Super Admin está em `frontend/src/components/layout/Sidebar.tsx`.
- O fluxo de tenants já parte de `/super-admin` e abre `TenantDetailsModal`; a funcionalidade deve viver nesse fluxo para evitar nova entrada plana no menu.

## Sobreposições e duplicações encontradas

- Há vocabulário de componentes misto no Super Admin: primitives compartilhadas e elementos manuais. O novo conteúdo deve usar as primitives existentes.
- Existem `shared/DataTable.tsx` e `ui/data-table.tsx`; nenhuma deve ser ampliada para esta visualização de listas pequenas.
- Não foi encontrado tipo ou chamada frontend para `management-state`; esta é a lacuna real.

## Lacunas reais

- Tipo frontend do contrato read-only.
- Método GET em `superAdminService`.
- Seção read-only dentro do detalhe do tenant, com estados sanitizados, alertas de readiness e retry.
- Testes focados da seção e do serviço.

## Arquivos que provavelmente serão alterados

- `frontend/src/services/superAdminService.ts`
- `frontend/src/components/super-admin/TenantDetailsModal.tsx`
- teste focado existente ou novo para o componente/serviço
- este relatório e o relatório de implementação.

## Arquivos que não devem ser duplicados

- `frontend/src/services/api.ts`
- proxy Next.js, interceptors, contexto de autenticação e seleção de tenant
- `Sidebar.tsx`, tabelas genéricas e componentes de diálogo.

## Plano mínimo de implementação

1. Adicionar tipos contratuais e um único GET no `superAdminService`.
2. Carregar o estado usando o `tenant.id` já selecionado no `TenantDetailsModal`.
3. Renderizar uma seção read-only com badge de readiness, alertas, listas de assignments e candidatos, skeleton, erro e retry.
4. Adicionar teste semântico para estados e garantir que não há ações mutáveis.

## Riscos e mitigação

- O contrato foi confrontado com `TenantLifecycleNotificationRecipientObservabilityService.managementState()`, `RecipientPolicyReadiness`, `Cargo` e `FuncionarioStatus`; o frontend agora valida o payload integralmente com schema estrito e rejeita campos desconhecidos, blocos ausentes e shapes órfãos inválidos.
- A área de detalhe já é extensa: o conteúdo permanece em componente específico, lazy e sem ações mutáveis.
- A corrida entre tenants é mitigada por sequência de requisição: somente a resposta da solicitação corrente pode atualizar loading, erro ou dados.
- A seção limpa dados e erros ao trocar de tenant, refaz um GET por tenant e preserva o estado ao alternar abas após a primeira visita, evitando chamada duplicada.
- A matriz automatizada cobre 401, 403, 404, 500, retry após erro, erro seguido de sucesso, troca durante loading e resposta atrasada do tenant anterior.

## Contrato real confirmado

- Readiness: `NOT_CONFIGURED`, `CONFIGURED_VALID`, `CONFIGURED_INVALID`, `LEGACY_ONLY`.
- `currentPrimaryOwnerAssignmentId`: obrigatório e nullable; é string apenas quando há exatamente um owner ativo.
- Assignment resolvido: `display.name`, `cargo` e `status` obrigatórios; `emailMasked` opcional.
- Assignment órfão: `recipientState = MISSING_FUNCIONARIO`; `display.name`, `cargo` e `status` nulos; `emailMasked` ausente.
- Candidato: `funcionarioId`, `name`, `cargo` e `status` obrigatórios; `emailMasked` opcional.
- Blocos e arrays do contrato são obrigatórios. O frontend não cria defaults nem corrige respostas inválidas.

## Inspeção visual real

Executada em Chromium local com o modal real e respostas HTTP interceptadas, sem credenciais ou chamadas de produção.

- Desktop 1440x1000 e viewport estreito 720x900: modal sem overflow horizontal (`scrollWidth === clientWidth`).
- Lista com 35 candidatos por papel: scroll interno confirmado (`scrollHeight 2972`, `clientHeight 256`).
- Skeleton ocupa a estrutura principal sem deslocamento lateral.
- Badges dos quatro readiness, alerta de owners múltiplos, assignment órfão e retry foram visualizados.
- Nomes longos quebram linha dentro dos cards.
- Contraste do badge `LEGACY_ONLY` foi corrigido para fundo âmbar claro e texto âmbar escuro; demais estados usam combinações equivalentes de alto contraste.
- Nenhum request mutável foi observado; todas as 11 chamadas capturadas no cenário visual foram GET.

Evidências: `docs/qa-pr414-skeleton-desktop.png`, `docs/qa-pr414-desktop.png`, `docs/qa-pr414-narrow.png` e `docs/qa-pr414-error-retry.png`.
