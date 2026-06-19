# Relatório Sprint 1.2 — Blindagem de Rotas Administrativas no Frontend

**Data:** 2026-06-19  
**Escopo:** Proteção de rotas `/dashboard/admin/*` contra acesso direto por URL  
**Backend:** não alterado

---

## Auditoria

### Mecanismos de proteção existentes (pré-sprint)

| Camada | Mecanismo | Cobertura |
|---|---|---|
| `AuthGuard` | Redireciona para `/` se sem token | Todo grupo `(protected)` |
| `AuthGuard` | Redireciona CAIXA de `/dashboard` genérico para `/caixa` | Cargo CAIXA |
| `dashboard/page.tsx` | `useEffect` com `router.replace()` | SUPER_ADMIN, COZINHEIRO, GARCOM, CAIXA |
| `RoleGuard` | Wrapper que exibe "Acesso Negado" | Apenas `/dashboard/mapa/configurar` |
| `FeatureGate` | Bloqueia por plano de assinatura | `/pontos-entrega`, `/agenda-eventos`, `/backup`, `/slug`, `/midias` |
| Sidebar | Filtra links visíveis por `cargo` | Navegação visual — não protege a rota |

### Tabela completa de rotas auditadas

| Página | Link no menu | Proteção por cargo (pré-sprint) | Risco |
|---|---|---|---|
| `/dashboard/admin/cardapio` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/mesas` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/funcionarios` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/ambientes` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/empresa` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/paginas-evento` | ADMIN only | ❌ Nenhuma | 🔴 Parcial |
| `/dashboard/admin/configuracoes/slug` | ADMIN only | FeatureGate (plano) — não verifica cargo | 🔴 Parcial |
| `/dashboard/admin/configuracoes/backup` | ADMIN only | FeatureGate (plano) — não verifica cargo | 🔴 Parcial |
| `/dashboard/admin/configuracoes/midias` | ADMIN only | FeatureGate (plano) — não verifica cargo | 🔴 Parcial |
| `/dashboard/admin/agenda-eventos` | ADMIN only | FeatureGate (plano) — não verifica cargo | 🔴 Parcial |
| `/dashboard/admin/pontos-entrega` | ADMIN only | FeatureGate (plano) — não verifica cargo | 🔴 Parcial |
| `/dashboard/mapa/configurar` | Via botão interno | `RoleGuard(['ADMIN', 'GERENTE'])` | 🟢 Seguro |

**Definição de classificações:**
- **🟢 Seguro:** usuário sem permissão é bloqueado antes da renderização
- **🔴 Parcial:** página renderiza, faz chamadas de API, backend retorna 403, tela entra em estado inconsistente (toast de erro / spinner eterno)

### Respostas às perguntas obrigatórias

1. **Página acessível por URL direta?** Sim — todas as rotas `/dashboard/admin/*` (exceto `/mapa/configurar`).
2. **Depende apenas de esconder menu?** Sim — o Sidebar filtrava os links mas a rota permanecia acessível.
3. **Existe guard frontend?** Somente em `/dashboard/mapa/configurar`.
4. **Existe redirecionamento?** Somente para usuários não autenticados e para o cargo CAIXA no `/dashboard` genérico.

---

## Riscos encontrados

- **GERENTE** acessando `/dashboard/admin/funcionarios`: página renderiza, chamada `GET /funcionarios` retorna dados (backend permite `ADMIN, GERENTE`), mas operações de criação/edição/exclusão falham com 403.
- **GARCOM, CAIXA, COZINHEIRO, BARTENDER** acessando qualquer `/dashboard/admin/*` via URL direta: página renderiza completamente, chamadas de API retornam 403, tela exibe mensagens de erro ou fica com dados vazios.
- **Nenhum dado sensível era exibido** (barreira do backend funcionava), mas a UX era completamente quebrada.

---

## Correção realizada

### Arquivo criado: `frontend/src/app/(protected)/dashboard/admin/layout.tsx`

```tsx
import { RoleGuard } from '@/components/guards/RoleGuard';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard allowedRoles={['ADMIN']} redirectTo="/dashboard">
      {children}
    </RoleGuard>
  );
}
```

**Por que esse approach:**
- Next.js App Router aplica o `layout.tsx` a **todas** as rotas filhas automaticamente — sem tocar em nenhuma página existente.
- Reutiliza o `RoleGuard` já existente em `components/guards/RoleGuard.tsx` — sem criar novo sistema.
- `redirectTo="/dashboard"` garante que GERENTE (que tem `/dashboard` acessível) seja redirecionado para a sua home em vez de ver "Acesso Negado". GARCOM, CAIXA e cargos operacionais verão o card "Acesso Negado" com botão para retornar à sua home correta.
- `SUPER_ADMIN` é tratado como caso especial no `hasRole()` de `types/auth.ts` (linha 51: `if (userRole === 'SUPER_ADMIN') return true;`) — continua tendo acesso total.

**Cobertura automática pelo layout:**
- `/dashboard/admin/cardapio`
- `/dashboard/admin/mesas`
- `/dashboard/admin/funcionarios`
- `/dashboard/admin/ambientes`
- `/dashboard/admin/empresa`
- `/dashboard/admin/paginas-evento`
- `/dashboard/admin/configuracoes/slug`
- `/dashboard/admin/configuracoes/backup`
- `/dashboard/admin/configuracoes/midias`
- `/dashboard/admin/agenda-eventos`
- `/dashboard/admin/pontos-entrega`
- Qualquer rota futura criada sob `/dashboard/admin/*`

---

## Possíveis regressões analisadas

| Cenário | Análise | Resultado |
|---|---|---|
| ADMIN acessa `/dashboard/admin/*` | `hasRole(['ADMIN'])` → true | ✅ Continua funcionando |
| SUPER_ADMIN acessa `/dashboard/admin/*` | `hasRole` retorna true para SUPER_ADMIN sempre | ✅ Continua funcionando |
| GERENTE acessa `/dashboard/admin/*` | RoleGuard bloqueia → `redirectTo="/dashboard"` | ✅ Redireciona graciosamente |
| GARCOM/CAIXA/COZINHEIRO acessa `/dashboard/admin/*` | RoleGuard mostra card "Acesso Negado" com botão home | ✅ UX correta, sem erro |
| `FeatureGate` em pontos-entrega, agenda-eventos, backup | Ainda é verificado após o RoleGuard — dois guardas em sequência | ✅ Sem conflito |
| `/dashboard/mapa/configurar` (já tinha `RoleGuard`) | Layout admin não cobre esta rota (está em `/dashboard/mapa/`, não `/dashboard/admin/`) | ✅ Sem alteração |
| Chamadas de API legítimas do ADMIN | Não afetadas | ✅ Sem alteração |
| Navegação via sidebar (links visíveis por cargo) | Não afetada — sidebar continua filtrando corretamente | ✅ Sem alteração |

---

## Testes executados

```
Frontend lint:  ✅ 0 erros (163 warnings pré-existentes)
Frontend build: ✅ exit 0
```

**Validação manual esperada por cargo:**

| Cargo | Acessa `/dashboard/admin/*` | Comportamento |
|---|---|---|
| ADMIN | ✅ Sim | Página carrega normalmente |
| SUPER_ADMIN | ✅ Sim | Página carrega normalmente (hasRole retorna true) |
| GERENTE | ❌ Não | Redirecionado para `/dashboard` |
| CAIXA | ❌ Não | Card "Acesso Negado" → botão para `/caixa` |
| GARCOM | ❌ Não | Card "Acesso Negado" → botão para `/garcom` |
| COZINHEIRO/BARTENDER | ❌ Não | Card "Acesso Negado" → botão para `/cozinha` |

---

## Conclusão

### Existe alguma rota administrativa ainda acessível apenas por URL direta?

**Não** — após a criação do `layout.tsx`, todas as rotas sob `/dashboard/admin/*` estão protegidas pelo `RoleGuard` antes de qualquer renderização de conteúdo.

A rota `/dashboard/mapa/configurar` já estava protegida com `RoleGuard(['ADMIN', 'GERENTE'])` e não foi alterada.

Não foi criado nenhum novo sistema de autorização, contexto ou provider. A correção reutiliza exclusivamente a infraestrutura existente (`RoleGuard` + App Router layouts).

---

## Critério de Aceitação

- [x] Auditoria completa realizada
- [x] Rotas administrativas mapeadas
- [x] Nenhum sistema novo criado
- [x] Proteções reutilizam infraestrutura existente (`RoleGuard`)
- [x] Usuário sem acesso não renderiza página administrativa
- [x] Frontend lint passa (0 erros)
- [x] Frontend build passa (exit 0)
- [x] Relatório criado
