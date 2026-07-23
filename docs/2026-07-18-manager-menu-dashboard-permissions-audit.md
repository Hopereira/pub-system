# Auditoria  Menu e dashboard do GERENTE

## Evidência visual

Foi confirmada divergência visual: ADMIN via menu lateral tinha acesso a rotinas administrativas operacionais, enquanto GERENTE não via `Gerir Cardápio`, `Ambientes`, `Agenda de Eventos` e `Páginas de Boas-Vindas`. Também havia atalho `Ver relatórios completos` no dashboard que precisava seguir a autorização real do backend.

## Regra de negócio

ADMIN é o dono do tenant e mantém acesso administrativo completo, limitado por plano e entitlements.

GERENTE administra a operação em nome do dono. Pode executar rotinas operacionais e administrativas não estruturais, mas não pode alterar Empresa, nome estrutural, slug/URL pública, exportação, plano, upgrade/downgrade, criação de novos ambientes de trabalho ou ações bloqueadas por plano/entitlement.

## Menu atual

| Item | ADMIN | GERENTE antes | GERENTE correto | Feature/plano |
|---|---:|---:|---:|---|
| Gerir Cardápio | sim | não | sim | sem feature no item atual |
| Ambientes | sim | não | sim, leitura/administração limitada | sem feature no item atual |
| Configuração de layout | sim | não | não | estrutural |
| Agenda de Eventos | sim | não | sim | `EVENTOS` |
| Páginas de Boas-Vindas | sim | não | sim | `CARDAPIO_DIGITAL` |
| Empresa | sim | não | não | estrutural |
| Slug e URL Pública | sim | não | não | `SLUG_URL` + estrutural |
| Exportação | sim | não | não | `BACKUP_EXPORT` + estrutural |
| Plano | sim | não | não | plano/assinatura |
| Relatórios completos | sim | link no dashboard dependia de regra local | não | endpoint ADMIN-only |

## Backend atual

Cardápio tinha mutações protegidas por `Cargo.ADMIN`. Pela regra corrigida, `Cargo.GERENTE` deve gerir cardápio.

Eventos e páginas de boas-vindas tinham endpoints privados protegidos por `Cargo.ADMIN`. Pela regra corrigida, `Cargo.GERENTE` pode gerir esses módulos quando a feature existir.

Ambientes já separava leitura e mutação estrutural: listar/visualizar permite cargos operacionais incluindo GERENTE; criar/editar/excluir permanece ADMIN-only.

Relatórios completos usam endpoint ADMIN-only em `PedidoAnalyticsController.getRelatorioGeral`; GERENTE não deve ver o atalho nem chamar esse endpoint como fluxo normal.

## Plano e capabilities

O menu combina cargo e feature. A política correta é:

```text
acesso = cargo autorizado AND feature/entitlement disponível
```

Sem feature, o padrão existente é manter item bloqueado quando `hideWhenLocked` não está ativo, ou esconder quando o item define `hideWhenLocked`.

## Cardápio

GERENTE deve ver `Gerir Cardápio` e backend deve permitir criar, editar e remover produtos. A leitura já não era restrita a ADMIN.

## Ambientes

| Ação | ADMIN | GERENTE | Evidência |
|---|---:|---:|---|
| Listar ambientes | sim | sim | controller permite GERENTE |
| Ver ambiente | sim | sim | controller permite GERENTE |
| Editar dados operacionais | sim | não confirmado como separado | rota `update` é ADMIN-only |
| Criar ambiente | sim | não | rota `create` é ADMIN-only |
| Excluir ambiente | sim | não | rota `remove` é ADMIN-only |
| Configurar layout | sim | não | mesa/layout usa mutações ADMIN-only |

## Configuração de layout

O layout analisado corresponde a configuração estrutural de mesas/mapa. Backend de mesas mantém criação/edição/posicionamento como ADMIN-only. GERENTE não recebe essa ação.

## Agenda de eventos

Com feature `EVENTOS`, GERENTE deve acessar e gerir eventos. Backend foi ajustado para permitir ADMIN e GERENTE nas rotas privadas do módulo.

## Páginas de boas-vindas

Com feature `CARDAPIO_DIGITAL`, GERENTE deve acessar e gerir páginas de boas-vindas. Backend foi ajustado para permitir ADMIN e GERENTE nas rotas privadas do módulo.

## Relatórios completos

O atalho `Ver relatórios completos` aponta para `/dashboard/relatorios`, cujo dado principal vem de endpoint ADMIN-only. GERENTE não deve ver o link. O dashboard também não deve chamar `getRelatorioGeral` para GERENTE.

## Divergências frontend/backend

Antes da correção:

- frontend escondia módulos operacionais permitidos para GERENTE;
- layout `/dashboard/admin/*` era ADMIN-only, bloqueando páginas que precisavam ser compartilhadas;
- dashboard podia tentar relatório completo quando a feature existia, apesar da restrição ADMIN-only;
- Ambientes precisava separar página de leitura das ações estruturais.

## Ferramentas

Graphify: consulta do grafo identificou `Sidebar`, `MobileMenu`, dashboard, layout admin e controllers de cardápio/eventos/boas-vindas/ambientes como dependências centrais.

Codebase Memory: recuperou decisões sobre ADMIN, GERENTE, `ROLES_GERENCIAIS`, planos e recipients. Todas as conclusões foram conferidas no código atual.

Context7: consultado para padrões oficiais de React, Next.js e Playwright; nenhuma biblioteca nova foi adicionada.

Serena: usado para localizar símbolos e referências de menu, cargos, guards e controllers.

UI UX Pro Max: revisão focada em menu consistente, ausência de atalhos inválidos, bloqueios claros por plano e ausência de overflow.

## Lacunas

Não há helper central único no frontend para todos os itens de menu; `Sidebar` e `MobileMenu` ainda duplicam a lista. A correção manteve a duplicação existente para diff mínimo.

## Fora de escopo

Recipients, Super Admin, onboarding, Empresa, slug, plano, preços, checkout, exportação, novo cargo, e-mail/outbox, migration e dados de produção.
