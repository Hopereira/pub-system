# Relatório de sessão  Menu e dashboard do GERENTE

## Objetivo

Auditar e corrigir a divergência entre a regra real do GERENTE e a UI/menu/dashboard, confirmando backend, plano/features e acesso direto.

## Auditoria

Menu: `Sidebar` e `MobileMenu` filtravam itens por cargo e feature. `Gerir Cardápio`, `Ambientes`, `Agenda de Eventos` e `Páginas de Boas-Vindas` estavam ADMIN-only.

Dashboard: `Ver relatórios completos` precisava ser ADMIN-only. A página também chamava `getRelatorioGeral` quando `ANALYTICS` existia, mesmo para GERENTE.

Backend: produtos, eventos e páginas de evento exigiam ADMIN nas mutações; ambientes já separava leitura de mutação estrutural; relatórios completos permanecem ADMIN-only.

## Política final

ADMIN: acesso administrativo completo, limitado por plano e entitlements.

GERENTE: rotinas operacionais e administrativas não estruturais.

Ações proibidas ao GERENTE: Empresa, nome estrutural, slug/URL pública, exportação, plano/upgrade/downgrade, criação de ambientes, exclusão/edição estrutural de ambientes, configuração de layout e relatórios completos.

Ambientes listar: sim.

Ambientes editar: não neste PR.

Ambientes criar: não.

Ambientes excluir: não.

Relatórios completos: ADMIN-only.

## Implementação

Menu corrigido para GERENTE em cardápio, ambientes, eventos e boas-vindas.

Layout admin liberado para ADMIN e GERENTE, com páginas estruturais protegidas por `RoleGuard` ADMIN-only.

Dashboard remove atalho de relatórios completos para GERENTE e evita chamada ao endpoint ADMIN-only.

Backend ajustado para GERENTE gerir produtos, eventos e páginas de boas-vindas.

Ambientes preserva ações estruturais somente para ADMIN.

## Testes executados

Frontend Jest: 3 suítes, 10 testes passando.

Backend Jest: 4 suítes, 48 testes passando.

Playwright: 2 cenários passando com mocks locais, sem produção.

## Validações

Frontend typecheck: aprovado.

Frontend lint: 0 erros, avisos preexistentes.

Frontend Jest: 3 suítes, 10 testes passando.

Frontend Playwright: 2 cenários passando com mocks locais. O setup foi ajustado para readiness TCP local, evitando compilar `/` como verificação de porta.

Frontend build: aprovado após rerun com rede liberada para `next/font` baixar Google Fonts.

Backend typecheck: aprovado.

Backend lint: 0 erros, avisos preexistentes.

Backend Jest: 4 suítes, 48 testes passando.

Backend build: aprovado.

Ainda devem ser executados no fechamento final desta sessão: `git diff --check`, `git status --short`, `git diff --stat` e `graphify update .`.

## Ferramentas

Graphify: grafo consultado para mapear menu, dashboard, layout admin e controllers.

Codebase Memory: decisões anteriores consultadas e confirmadas no código.

Context7: documentação oficial de React, Next.js e Playwright consultada.

Serena: navegação por símbolos e referências usada na auditoria.

Playwright: validação funcional local com mocks.

UI UX Pro Max: revisão de menu, bloqueios e overflow.

## Fora de escopo

Não houve commit, push, PR, merge, deploy, mutation em produção, migration, e-mail/outbox, alteração de recipients, onboarding, plano comercial, Empresa, slug, exportação ou checkout.
