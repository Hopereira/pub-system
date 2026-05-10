# Tour Geral dos Módulos do Administrador

**Data:** 2026-05-10
**Status:** ✅ Implementado

---

## Objetivo

Responder três perguntas para o ADMIN/GERENTE:
1. **Onde fica cada coisa?** — localiza cada módulo no menu lateral
2. **Para que serve cada módulo?** — explica o propósito em uma frase
3. **Quando devo usar?** — contextualiza a área no fluxo operacional

Este tour **não** ensina como usar botões (isso é o "Como usar esta tela?").
Este tour **não** mostra o que falta configurar (isso é o Checklist).

---

## Diferença entre os modos de ajuda

| Modo | Responde | Quando usar |
|---|---|---|
| **Tour dos Módulos** | Onde fica? Para que serve? | Primeiro acesso, apresentação da equipe |
| **Como usar esta tela?** | Como clico? Como preencho? | Aprendendo uma tela específica |
| **Checklist de configuração** | O que falta configurar? | Implantação do tenant |
| **Tour inicial (P0)** | O que é o sistema? | Primeiro login |

---

## Módulos cobertos

| ID do step | Módulo | Selector DOM |
|---|---|---|
| `module-dashboard` | Dashboard | `data-help-id="module-dashboard"` |
| `module-pedidos` | Gestão de Pedidos | `data-help-id="module-pedidos"` |
| `module-mesas-mapa` | Mapa de Mesas | `data-help-id="module-mesas-mapa"` |
| `module-caixa` | Caixa | `data-help-id="module-caixa"` |
| `module-mesas` | Gerir Mesas | `data-help-id="module-mesas"` |
| `module-cardapio` | Cardápio | `data-help-id="module-cardapio"` |
| `module-funcionarios` | Funcionários | `data-help-id="module-funcionarios"` |
| `module-ambientes` | Ambientes | `data-help-id="module-ambientes"` |
| `module-pontos-entrega` | Pontos de Entrega | `data-help-id="module-pontos-entrega"` |
| `module-eventos` | Eventos | `data-help-id="module-eventos"` |
| `module-empresa` | Empresa | `data-help-id="module-empresa"` |
| `module-configuracoes` | Configurações | `data-help-id="module-configuracoes"` |

**Total:** 12 steps × filtro por role → ADMIN vê todos, GERENTE vê os 4 marcados.

---

## Permissões

| Cargo | Acesso |
|---|---|
| ADMIN | ✅ — todos os 12 steps |
| GERENTE | ✅ — steps com `roles: ['ADMIN', 'GERENTE']` (dashboard, pedidos, mapa de mesas, caixa) |
| CAIXA / GARCOM / COZINHEIRO | ❌ — botão Ajuda não aparece |
| SUPER_ADMIN | ❌ — botão Ajuda não aparece fora de contexto tenant |

---

## Como foi implementado

### Arquivo de steps
`src/help/steps/adminModulesTourSteps.ts`
- `priority: 'MODULE_TOUR'` (novo union adicionado a `HelpStep`)
- Todos os steps têm `route: '/dashboard'` — o tour não navega entre páginas
- Elementos ausentes no DOM → overlay exibe scrim fullscreen (fallback existente)

### Sidebar
`src/components/layout/Sidebar.tsx`
- Campo `moduleHelpId?: string` adicionado a `NavLink`
- `{...(link.moduleHelpId ? { 'data-help-id': link.moduleHelpId } : {})}` no `<Link>`

### Barrel de steps
`src/help/tenantAdminHelpSteps.ts`
- Exporta `adminModulesTourSteps`, `moduleTourSteps`, `getModuleTourSteps(userRole)`
- `allSteps` e `p0TourSteps` **não modificados**

### Botão Ajuda
`src/components/help/GuidedHelpButton.tsx`
- Evoluído de botão simples para **dropdown discreto** com 4 opções:
  1. **Conhecer módulos do sistema** — inicia `moduleTourSteps`
  2. **Como usar esta tela?** — inicia steps da rota atual (desabilitado se não houver)
  3. **Checklist de configuração** — dispara `CustomEvent('checklist:reopen')`
  4. **Reiniciar tour inicial** — inicia `p0TourSteps`

### Comunicação com o Checklist
- O botão Ajuda dispara `window.dispatchEvent(new CustomEvent('checklist:reopen'))`
- O `TenantSetupChecklist` escuta esse evento e chama `reopen()`
- Zero instâncias extras do hook — sem requisições duplicadas

---

## Como adicionar um novo módulo

1. Adicionar `moduleHelpId: 'module-xxx'` ao item correspondente em `baseNavLinks` no `Sidebar.tsx`
2. Adicionar o step em `adminModulesTourSteps.ts`:
```ts
{
  id: 'module-xxx',
  route: '/dashboard',
  selector: 'module-xxx',
  title: 'Nome do módulo',
  description: 'Para que serve em uma frase.',
  position: 'right',
  priority: 'MODULE_TOUR',
  roles: ['ADMIN'],
}
```
3. Não é necessário atualizar mais nenhum arquivo — `getModuleTourSteps` filtra automaticamente.

---

## Testes manuais

- [ ] Login ADMIN → clicar "Ajuda" → dropdown com 4 opções aparece
- [ ] "Conhecer módulos do sistema" → tour destaca Dashboard no sidebar
- [ ] Avançar por todos os módulos visíveis sem erro
- [ ] Módulo ausente (ex: Pontos de Entrega bloqueado por plano) → scrim fullscreen, sem quebra
- [ ] "Como usar esta tela?" desabilitado em telas sem steps (ex: /dashboard/perfil)
- [ ] "Como usar esta tela?" ativo na tela de empresa → tour de empresa inicia
- [ ] "Checklist de configuração" → checklist reabre no dashboard
- [ ] "Reiniciar tour inicial" → tour P0 inicia
- [ ] ESC fecha tour sem gravar dismissed
- [ ] Fechar dropdown clicando fora
- [ ] Login GERENTE → vê apenas 4 módulos no tour (dashboard, pedidos, mesas, caixa)
- [ ] Login GARÇOM → botão Ajuda não aparece
- [ ] Mobile → dropdown não ultrapassa largura da tela (right-0 fixo)
- [ ] Sidebar continua funcionando normalmente com data-help-id adicionados

---

## Build

- `tsc --noEmit` ✅ — 0 erros
- `npm run build` ✅ — 69/69 páginas
