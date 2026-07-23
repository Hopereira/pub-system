# Implementação  Menu e dashboard do GERENTE

## Correção aplicada

O menu lateral e o menu mobile agora permitem GERENTE nos módulos operacionais:

- `Gerir Cardápio`;
- `Ambientes`;
- `Agenda de Eventos`, respeitando `EVENTOS`;
- `Páginas de Boas-Vindas`, respeitando `CARDAPIO_DIGITAL`.

O layout `/dashboard/admin/*` passou a permitir ADMIN e GERENTE, mas páginas estruturais receberam `RoleGuard` ADMIN-only para preservar acesso direto bloqueado.

## Backend

Foram ajustados controllers de:

- produtos: mutações agora permitem `Cargo.ADMIN` e `Cargo.GERENTE`;
- eventos: rotas privadas agora permitem `Cargo.ADMIN` e `Cargo.GERENTE`;
- páginas de evento: rotas privadas agora permitem `Cargo.ADMIN` e `Cargo.GERENTE`.

Ambientes não teve mutações liberadas para GERENTE. A política permanece: GERENTE visualiza a tela/lista; ADMIN cria, edita, exclui e configura layout.

## Dashboard

O atalho `Ver relatórios completos` agora aparece somente para ADMIN com `ANALYTICS`.

O dashboard não chama `getRelatorioGeral` para GERENTE. O GERENTE preserva métricas operacionais permitidas e dados financeiros quando o plano autoriza.

## Páginas estruturais preservadas

Continuam ADMIN-only por `RoleGuard`:

- Empresa;
- slug e URL pública;
- exportação/backup;
- mídias estruturais;
- funcionários;
- gerir mesas;
- pontos de entrega;
- configurar mapa/layout;
- relatórios completos.

## Ambientes

GERENTE pode acessar a página e visualizar ambientes existentes. Os botões `Adicionar Novo Ambiente`, `Configurar Layout`, `Editar` e `Apagar` são renderizados apenas para ADMIN.

## Feature checks

Foram reutilizados `FeatureGate`, `usePlanFeatures` e as features existentes. Não foi criada nova capability nem nova matriz paralela.

## Playwright

Foi adicionado spec mockado e local para GERENTE:

- menu com plano completo;
- menu com plano limitado;
- dashboard sem atalho de relatório completo;
- acesso direto a `/dashboard/relatorios` bloqueado;
- Ambientes sem ações estruturais para GERENTE;
- ausência de overflow horizontal.

O setup do Playwright foi corrigido para iniciar Next em processo destacado no Windows, mantendo teardown funcional.

A causa do travamento anterior era a verificação HTTP de readiness em `/`, que compilava a aplicação e dependia de fonte externa em ambiente com rede restrita. O setup agora usa checagem TCP da porta local.

## Testes

Frontend Jest:

- `Sidebar.test.tsx`;
- `dashboard/page.test.tsx`;
- `dashboard/admin/ambientes/page.test.tsx`.

Backend Jest:

- `produto.controller.spec.ts`;
- `ambiente.controller.spec.ts`;
- `evento.controller.spec.ts`;
- `pagina-evento.controller.spec.ts`.

Playwright:

- `e2e/specs/manager-menu-dashboard.spec.ts`.

Validações finais:

- frontend typecheck: aprovado;
- frontend lint: 0 erros;
- frontend build: aprovado com rede liberada para `next/font`;
- backend typecheck: aprovado;
- backend lint: 0 erros;
- backend build: aprovado.

## Duplicações evitadas

Não foi criado segundo menu, nova policy global, novo cargo, nova feature, novo endpoint ou nova página. A duplicação existente entre `Sidebar` e `MobileMenu` foi mantida, apenas corrigida nos mesmos itens.

Duplicate manager permission implementation review: PASS.

## Fora de escopo

Não foram alterados recipients, Super Admin, onboarding, planos comerciais, Empresa, slug, exportação, checkout, e-mail/outbox, migrations ou dados de produção.
