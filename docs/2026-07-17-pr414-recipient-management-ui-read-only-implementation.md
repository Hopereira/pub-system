# Implementação — Recipient Management UI read-only

## Objetivo

Exibir o estado de destinatários de lifecycle de um tenant no Super Admin sem ativar mutações.

## Auditoria considerada

`docs/2026-07-17-pr414-recipient-management-ui-read-only-audit.md`.

## Arquivos alterados

- `frontend/src/services/superAdminService.ts`
- `frontend/src/components/super-admin/TenantDetailsModal.tsx`
- `frontend/src/components/super-admin/RecipientManagementSection.tsx`
- testes focados de serviço e do modal.

## Componentes reutilizados

- `Card`, `Badge`, `Button`, `Skeleton` e ícones Lucide.
- `TenantDetailsModal` como contexto de tenant selecionado.
- `api` por meio de `superAdminService`.

## Código novo criado e justificativa

- `RecipientManagementSection`: componente pequeno de apresentação e consulta do estado read-only. Foi necessário porque não existia visualização equivalente do contrato `management-state`; ele não cria infraestrutura HTTP, navegação ou seleção de tenant.
- Tipos do contrato e um único método GET em `superAdminService`.

## Duplicações evitadas

- Não foi criado cliente Axios, proxy, hook de tenant, rota, tabela genérica ou modal paralelo.
- A seção foi inserida no modal de detalhe já existente.

## Contrato consumido

`GET /super-admin/entitlements/lifecycle-notifications/recipients/management-state?tenantId=<seleção atual>`.

## Estados de UI cobertos

- tenant ausente, loading, erro com mensagens para 400/401/403/404/500 e retry;
- `NOT_CONFIGURED`, `CONFIGURED_VALID`, `CONFIGURED_INVALID` e `LEGACY_ONLY`;
- zero, um ou múltiplos primary owners; billing/security vazios ou múltiplos;
- assignment órfão preservado sem PII; candidatos vazios; dados sanitizados do backend.

## Segurança e sanitização

- Não há POST, PUT, PATCH ou DELETE neste fluxo.
- E-mail exibido somente a partir de `emailMasked`; IDs técnicos, CPF, telefone, hashes, metadata e payload bruto não são renderizados.
- Não há fallback de owner, inferência de readiness ou regra por plano no frontend.

## Testes adicionados ou alterados

- `superAdminService.test.ts`: GET, query `tenantId`, ausência de POST/DELETE e rejeição de payloads com readiness desconhecido, órfão inválido, campo obrigatório ausente, arrays ausentes ou campo extra.
- `RecipientManagementSection.test.tsx`: matriz 401/403/404/500, retry erro→sucesso, limpeza na troca de tenant, corrida com resposta antiga e uma chamada por tenant.
- `TenantDetailsModal.test.tsx`: lazy loading, chamada única ao alternar abas, owners múltiplos, órfão, readiness inválido/não configurado/legado, candidatos vazios e ausência de ações mutáveis.

## Validações executadas

- `npm run typecheck` em `frontend` — passou, zero erros.
- `npm run lint` em `frontend` — passou com 150 warnings preexistentes, zero erros.
- `npm test -- --runInBand src/components/super-admin/RecipientManagementSection.test.tsx src/components/super-admin/TenantDetailsModal.test.tsx src/services/__tests__/superAdminService.test.ts` — 3 suítes e 24 testes passaram.
- `npm run build` em `frontend` — concluído com sucesso: compilação em 13,8s, TypeScript concluído e 78 páginas estáticas geradas. Permanecem apenas avisos preexistentes de instrumentação Sentry e múltiplos lockfiles.
- Inspeção visual Chromium — desktop 1440x1000 e viewport 720x900, listas longas, skeleton, readiness, owners múltiplos, órfão e retry aprovados após correção de contraste.

## Evidências

- O método usa exclusivamente `api.get` e os testes verificam que nenhum POST/DELETE é disparado.
- A UI informa que as ações de gestão serão disponibilizadas em etapa posterior e não renderiza botões desabilitados de mutação.

## Fora de escopo preservado

Nenhuma alteração de backend, entidade, migration, contrato, feature flag, entrega de notificações, deploy ou ação mutável.

## Hardening de contrato e concorrência

- O payload passa por schema Zod estrito antes de chegar ao componente; respostas incompletas ou com campos desconhecidos falham explicitamente.
- A união de assignments diferencia `RESOLVED` de `MISSING_FUNCIONARIO`, impedindo que o frontend trate e-mail como disponível no órfão.
- Uma sequência monotônica de requisição impede que resposta atrasada do tenant anterior sobrescreva o atual.
- Ao trocar tenant, dados e erros anteriores são limpos antes do novo GET.
- A aba continua lazy: nenhum GET antes da primeira visita. Depois de visitada, fica montada e não duplica chamadas ao alternar abas.

## Evidências visuais

- `docs/qa-pr414-skeleton-desktop.png`
- `docs/qa-pr414-desktop.png`
- `docs/qa-pr414-narrow.png`
- `docs/qa-pr414-error-retry.png`

## Riscos restantes

- A inspeção foi local com respostas HTTP interceptadas e contrato real reproduzido; não foi uma navegação autenticada contra produção.
- Os 150 warnings de lint e os avisos de build citados são preexistentes e permanecem fora do escopo.
- O modal legado ainda tem muitas abas e depende de scroll horizontal em larguras menores; o conteúdo de destinatários não adicionou overflow próprio.

## Veredito do micro-PR

`READY_FOR_PR_READ_ONLY`

Os critérios de fechamento do PR #414.1 foram atendidos. Mutações permanecem fora deste PR e devem exigir confirmação forte, idempotência e concorrência explícita em entrega separada.

## Duplicate implementation review

PASS — pesquisa por endpoint, readiness, seletor de tenant, badges, tratamento de erro e componente novo confirmou um único GET no serviço compartilhado e extensão do modal existente.
