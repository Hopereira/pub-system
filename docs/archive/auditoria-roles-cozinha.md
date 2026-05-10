# Auditoria — Roles COZINHA vs COZINHEIRO

**Data:** 2026-05-09  
**Fase:** 4 — Padronização de Roles  
**Status:** ✅ Compatibilidade implementada

---

## 📋 Contexto

O enum PostgreSQL `funcionarios_cargo_enum` contém ambos os valores:
- `COZINHA` — valor **original** (criado junto com o banco)
- `COZINHEIRO` — valor **adicionado** na migration `1707660000000-AddMissingCargoEnumValues`

Registros legados no banco têm `cargo = 'COZINHA'`. O sistema precisa tratá-los como `COZINHEIRO` sem quebrar login, permissões nem telas.

---

## 🗺️ Mapeamento Completo de Ocorrências

### Backend (`backend/src/`)

| Arquivo | Linha | Uso | Status |
|---------|-------|-----|--------|
| `modulos/funcionario/enums/cargo.enum.ts` | 8 | `COZINHA = 'COZINHA'` no enum | ✅ Mantido (alias legado) |
| `modulos/funcionario/enums/cargo.enum.ts` | 20–23 | `normalizeCargo()` | ✅ Criado (Fase 4) |
| `modulos/funcionario/enums/cargo.enum.ts` | 35–36 | `ROLES_OPERACIONAIS`, `ROLES_PREPARO` | ✅ Inclui ambos |
| `auth/auth.service.ts` | 155 | JWT gerado com `normalizeCargo(user.cargo)` | ✅ Corrigido (Fase 4) |
| `auth/refresh-token.service.ts` | 120 | Refresh JWT com `normalizeCargo()` | ✅ Corrigido (Fase 4) |
| `auth/guards/roles.guard.ts` | 29 | Comparação `user.cargo === role` | ✅ Seguro (JWT já normalizado) |
| `auth/strategies/jwt.strategy.ts` | 45 | `cargo: payload.cargo` | ✅ Seguro (JWT já normalizado) |
| `modulos/turno/turno.controller.ts` | 49, 75, 113 | `@Roles(..., Cargo.COZINHEIRO, Cargo.COZINHA, ...)` | ✅ Inclui ambos |
| `modulos/pedido/pedido.controller.ts` | 114, 136, 170, 197, 211 | `@Roles(..., Cargo.COZINHEIRO, Cargo.COZINHA, ...)` | ✅ Inclui ambos |
| `modulos/ambiente/ambiente.controller.ts` | 50, 62 | `@Roles(..., Cargo.COZINHEIRO, Cargo.COZINHA, ...)` | ✅ Inclui ambos |
| `modulos/comanda/comanda.controller.ts` | 63 | `@Roles(..., Cargo.COZINHEIRO, Cargo.COZINHA, ...)` | ✅ Inclui ambos |
| `modulos/caixa/caixa.controller.ts` | 109 | `@Roles(..., Cargo.COZINHEIRO, Cargo.COZINHA, ...)` | ✅ Inclui ambos |
| `modulos/avaliacao/avaliacao.controller.ts` | 91 | `@Roles(..., Cargo.COZINHA, Cargo.COZINHEIRO, ...)` | ✅ Inclui ambos |

### Frontend (`frontend/src/`)

| Arquivo | Linha | Uso | Status |
|---------|-------|-----|--------|
| `types/auth.ts` | 3 | `UserRole` type | ✅ Inclui `'COZINHA'` (Fase 4) |
| `types/auth.ts` | 39–42 | `normalizeCargo()` | ✅ Criado (Fase 4) |
| `types/auth.ts` | 44–54 | `hasRole()` — usa `normalizeCargo()` | ✅ Corrigido (Fase 4) |
| `types/auth.ts` | 57–59 | `isPreparoRole()` — inclui `'COZINHA'` | ✅ Corrigido (Fase 4) |
| `types/funcionario.ts` | 4 | `CargoType` inclui ambos | ✅ Já correto |
| `types/funcionario.ts` | 27, 30 | `getCargosDisponiveis` inclui ambos | ✅ Já correto (legado) |
| `types/funcionario.ts` | 49 | `CARGO_LABELS.COZINHA = 'Cozinha'` | ✅ Label amigável mantida |
| `components/guards/RoleGuard.tsx` | 75–77 | `getHomePage()` | ✅ `COZINHA` adicionado (Fase 4) |
| `components/layout/Sidebar.tsx` | 116–117 | Inclui ambos nas roles | ✅ Já correto |
| `components/layout/MobileMenu.tsx` | 68 | `/cozinha` link | ✅ `COZINHA` adicionado (Fase 4) |
| `components/layout/TabBar.tsx` | 52 | `preparoTabs` label | ✅ Comentário descritivo apenas |
| `components/funcionarios/FuncionarioFormDialog.tsx` | 33 | `CARGOS_DISPONIVEIS` inclui ambos | ⚠️ Ver nota abaixo |
| `app/(protected)/dashboard/page.tsx` | 47, 85 | `cargoOperacional` inclui ambos | ✅ Já correto |

---

## ⚠️ Nota: `FuncionarioFormDialog.tsx`

O componente exibe `COZINHA` e `COZINHEIRO` como opções separadas no dropdown de criação de funcionário. **Novas criações devem usar `COZINHEIRO`.**

**Ação recomendada na Fase 5:** Remover `'COZINHA'` de `CARGOS_DISPONIVEIS` após a migration `1748000000000-NormalizeCozinhaToCozinheiro` ser aplicada.

---

## 🔑 Solução Implementada (Fase 4)

### Backend
1. `normalizeCargo(cargo)` em `cargo.enum.ts` — `COZINHA → COZINHEIRO`
2. Aplicado no `auth.service.ts` ao gerar JWT (login e refresh)
3. Todos os `@Roles()` já incluem ambos os valores — seguro

### Frontend
1. `normalizeCargo(cargo)` em `auth.ts` — `COZINHA → COZINHEIRO`
2. `hasRole()` normaliza antes de comparar
3. `isPreparoRole()` inclui `'COZINHA'`
4. `RoleGuard.tsx` redireciona `COZINHA` → `/cozinha`
5. `MobileMenu.tsx` exibe link `/cozinha` para `COZINHA`

---

## 🛡️ Garantias de Compatibilidade

| Cenário | Resultado |
|---------|----------|
| Usuário com `cargo=COZINHA` faz login | ✅ JWT recebe `cargo=COZINHEIRO` (normalizado) |
| Token antigo com `cargo=COZINHA` na sessão | ✅ `hasRole()` normaliza na verificação |
| Tela de preparo (`/cozinha`) | ✅ Acessível para COZINHA e COZINHEIRO |
| Sidebar e menu mobile | ✅ Link aparece para COZINHA e COZINHEIRO |
| Criação de funcionário com COZINHA | ✅ Ainda funciona (frontend aceita) |
| `isPreparoRole()` com COZINHA | ✅ Retorna true |
| API routes com COZINHA no JWT antigo | ✅ `@Roles()` já inclui ambos |

---

## 📌 Próxima Fase (Fase 5) — Após Confirmar Estabilidade

1. Aplicar migration `1748000000000-NormalizeCozinhaToCozinheiro`
2. Remover `'COZINHA'` de `CARGOS_DISPONIVEIS` no `FuncionarioFormDialog.tsx`
3. Remover `Cargo.COZINHA` dos `@Roles()` duplicados
4. Remover `normalizeCargo()` (torna-se identidade)
5. Remover `COZINHA` do enum e dos tipos

---

**Auditoria realizada em:** 2026-05-09  
**Referência:** `docs/database/role-cozinha-migration-plan.md`
