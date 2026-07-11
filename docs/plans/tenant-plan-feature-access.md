# Tenant Plan Feature Access

**Última atualização:** 2026-05-10  
**Fonte da verdade:** `backend/src/common/tenant/services/plan-features.service.ts`  
**Status:** Ativo em produção

---

## 1. Mapa de Features por Plano

| Feature (código) | FREE | BASIC | PRO | ENTERPRISE |
|---|:---:|:---:|:---:|:---:|
| `pedidos` | ✅ | ✅ | ✅ | ✅ |
| `comandas` | ✅ | ✅ | ✅ | ✅ |
| `mesas` | ✅ | ✅ | ✅ | ✅ |
| `produtos` | ✅ | ✅ | ✅ | ✅ |
| `funcionarios` | ✅ | ✅ | ✅ | ✅ |
| `cardapio_digital` | ✅ | ✅ | ✅ | ✅ |
| `turnos` | ✅ | ✅ | ✅ | ✅ |
| `avaliacoes` | ✅ | ✅ | ✅ | ✅ |
| `clientes` | ❌ | ✅ | ✅ | ✅ |
| `eventos` | ❌ | ✅ | ✅ | ✅ |
| `pontos_entrega` | ❌ | ✅ | ✅ | ✅ |
| `analytics` | ❌ | ✅ | ✅ | ✅ |
| `relatorios_avancados` | ❌ | ❌ | ✅ | ✅ |
| `medalhas` | ❌ | ❌ | ✅ | ✅ |
| `caixa_avancado` | ❌ | ❌ | ✅ | ✅ |
| `slug_url` | ❌ | ❌ | ✅ | ✅ |
| `backup_export` | ❌ | ❌ | ✅ | ✅ |
| `media_manager` | ❌ | ❌ | ✅ | ✅ |
| `api_externa` | ❌ | ❌ | ❌ | ✅ |
| `webhooks` | ❌ | ❌ | ❌ | ✅ |
| `white_label` | ❌ | ❌ | ❌ | ✅ |
| `multi_unidade` | ❌ | ❌ | ❌ | ✅ |
| `suporte_prioritario` | ❌ | ❌ | ❌ | ✅ |

> **Fonte da verdade:** tabela `plans` no banco (editável pelo SUPER_ADMIN via `/super-admin/planos/gestao`).  
> O array `PLAN_FEATURES` em `plan-features.service.ts` é o **fallback hardcoded** caso a tabela esteja indisponível.

---

## 2. Rotas Bloqueadas por Feature

| Rota | Feature requerida | Plano mínimo |
|---|---|---|
| `/dashboard/admin/agenda-eventos` | `eventos` | BASIC |
| `/dashboard/admin/pontos-entrega` | `pontos_entrega` | BASIC |
| `/dashboard/relatorios` | `analytics` | BASIC |
| `/dashboard/admin/configuracoes/slug` | `slug_url` | PRO |
| `/dashboard/admin/configuracoes/backup` | `backup_export` | Configurável por plano |
| `/dashboard/admin/configuracoes/midias` | `media_manager` | PRO |

### Proteção de rota (frontend)
Cada página acima usa `<FeatureGate feature={Feature.X} fallback={<UpgradeCard />}>`.  
Se o plano não permite, exibe card de upgrade com link para `/dashboard/configuracoes/plano?feature=X`.  
O usuário **não** é redirecionado silenciosamente — vê explicação e botão.

---

## 3. Endpoints Backend Protegidos

| Endpoint | Feature guard | Método |
|---|---|---|
| `GET /tenant/me/export` | `backup_export` | `@RequireFeature(Feature.BACKUP_EXPORT)` |
| `GET /tenant/me/media` | `media_manager` | `@RequireFeature(Feature.MEDIA_MANAGER)` |
| `DELETE /tenant/me/media/:id` | `media_manager` | `@RequireFeature(Feature.MEDIA_MANAGER)` |
| `PATCH /empresa/slug` | `slug_url` | `@RequireFeature(Feature.SLUG_URL)` |
| `GET /empresa/slug` | — | Livre (leitura pública do slug atual) |

Resposta 403 estruturada para o interceptor do frontend:
```json
{
  "statusCode": 403,
  "message": "Esta funcionalidade não está disponível no plano X. Faça upgrade para ter acesso.",
  "feature": "backup_export"
}
```

---

## 4. Sidebar — Comportamento por Feature

### Links afetados (ADMIN)

| Link | Feature | Bloqueado (FREE/BASIC) | Mensagem ao passar mouse |
|---|---|---|---|
| Agenda de Eventos | `eventos` | ✅ | "Plano Básico ou superior · 14 dias grátis" |
| Pontos de Entrega | `pontos_entrega` | ✅ | "Plano Básico ou superior · 14 dias grátis" |
| Relatórios | `analytics` | ✅ FREE | "Plano Básico ou superior · 14 dias grátis" |
| Slug e URL Pública | `slug_url` | ✅ FREE+BASIC | "Plano Pro ou superior · 7 dias grátis" |
| Exportação de dados | `backup_export` | ✅ quando a feature não está no plano | "Disponível conforme configuração do plano" |
| Mídias e Fotos | `media_manager` | ✅ FREE+BASIC | "Plano Pro ou superior · 7 dias grátis" |

### Visual de item bloqueado
- Item continua **visível** no sidebar (não é ocultado)
- Estilo: **opaco** (`opacity-40`), `cursor-not-allowed`
- Ícone: 🔒 (cadeado pequeno, discreto)
- Tooltip ao passar mouse: plano mínimo + opção de trial + link "Ver planos →"
- **Sem ícone de coroa solta** — coroas foram removidas

### Visual de item acessível
- Link normal com ícone de cor
- Sem badge extra de "premium" — a feature é transparente quando liberada

---

## 5. Relação com Super Admin

A tela `/super-admin/planos/gestao` controla as features na tabela `plans`.  
O campo `features` da tabela é um array de strings (ex: `["eventos", "pontos_entrega", "slug_url"]`).

O `FeatureGuard` do backend busca features **do banco**, com fallback para `PLAN_FEATURES` hardcoded:

```
Tenant request → FeatureGuard → getFeaturesFromDb(plano) → tabela plans
                                                          ↓ fallback
                                                     PLAN_FEATURES[]
```

O frontend consulta `GET /plan/features` (TTL 60s) e usa o mesmo resultado.

**Se o Super Admin alterar features de um plano:**
- Backend: cache do `FeatureGuard` expira em 5 minutos automaticamente
- Frontend: cache do `usePlanFeatures` expira em 60 segundos ou ao invalidar

---

## 6. Como Adicionar uma Nova Feature

1. **Backend** — `plan-features.service.ts`:
   - Adicionar `NOVA_FEATURE = 'nova_feature'` ao enum `Feature`
   - Adicionar ao array do plano correto em `PLAN_FEATURES`
   - Adicionar `@RequireFeature(Feature.NOVA_FEATURE)` no controller

2. **Frontend** — `usePlanFeatures.tsx`:
   - Adicionar `NOVA_FEATURE = 'nova_feature'` ao enum `Feature`

3. **Sidebar** — `Sidebar.tsx`:
   - Adicionar `feature: Feature.NOVA_FEATURE` no navlink
   - Adicionar entrada em `FEATURE_PLAN_INFO` com `minPlan` e `trialDias`

4. **Rota** — `page.tsx`:
   - Envolver conteúdo em `<FeatureGate feature={Feature.NOVA_FEATURE} fallback={...}>`

5. **Super Admin** — atualizar seed `DatabaseSeedService` para refletir na tabela `plans`

---

## 7. Checklist de Testes Manuais

### FREE
- [ ] Slug e URL Pública → bloqueado (cadeado no sidebar + card na rota)
- [ ] Exportação de dados → bloqueado quando `backup_export` não está no plano
- [ ] Mídias e Fotos → bloqueado
- [ ] Agenda de Eventos → bloqueado
- [ ] Pontos de Entrega → bloqueado
- [ ] Relatórios → bloqueado
- [ ] Dashboard, cardápio, mesas → funcionando

### BASIC
- [ ] Slug, Exportação de dados, Mídias → bloqueados quando as respectivas features não estão no plano
- [ ] Agenda de Eventos → liberado (se feature `eventos` estiver na tabela)
- [ ] Pontos de Entrega → liberado
- [ ] Relatórios → liberado

### PRO
- [ ] Tudo liberado exceto features Enterprise
- [ ] Slug, Exportação de dados, Mídias → liberados quando as respectivas features estão no plano
- [ ] Nada bloqueado indevidamente

### ENTERPRISE
- [ ] Tudo liberado
- [ ] Nenhum cadeado no sidebar

### Super Admin
- [ ] `/super-admin/planos/gestao` funcionando
- [ ] Alteração de features reflete no tenant após refresh
- [ ] Super Admin não é bloqueado nas rotas próprias
