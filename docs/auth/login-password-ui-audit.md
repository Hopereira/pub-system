# Auditoria de UI de Login e Senha — Pub System

**Data:** 2026-05-10  
**Fase:** 14 — Melhorias de UX em Login

---

## Telas com Campo de Senha

| Rota | Arquivo | Campo senha? | Show/Hide? | Link recuperar? | Endpoint usado | Status |
|------|---------|:-----------:|:----------:|:---------------:|----------------|--------|
| `/login` | `src/app/(auth)/login/page.tsx` | ✅ | ❌ | ❌ | `POST /api/auth/login` (BFF) | 🔧 Corrigir |
| `/t/[slug]/login` | `src/app/t/[slug]/login/page.tsx` | ✅ | ❌ | ❌ | `POST /api/auth/login` (BFF) via AuthContext | 🔧 Corrigir |
| `/definir-senha` | `src/app/(public)/definir-senha/page.tsx` | ✅ (2 campos) | ❌ | — | `POST /senha/definir` | 🔧 Corrigir |
| `/primeiro-acesso` | `src/app/(public)/primeiro-acesso/page.tsx` | ✅ (2 campos) | ❌ | — | `POST /registro/publico` | 🔧 Corrigir |
| `/recuperar-senha` | — | ❌ (campo email) | — | — | `POST /senha/recuperar` | 🆕 Criar |

---

## Backend — Endpoints de Senha

| Endpoint | Método | Proteção | Descrição |
|----------|--------|----------|-----------|
| `/senha/recuperar` | POST | `@Public`, `@SkipTenantGuard` | Solicita link de reset por email |
| `/senha/validar-token` | GET | `@Public`, `@SkipTenantGuard` | Valida se token é válido |
| `/senha/definir` | POST | `@Public`, `@SkipTenantGuard` | Define nova senha com token |

**Conclusão:** Backend está completo. Apenas frontend precisa de ajustes.

---

## Plano de Ação

1. ✅ Criar `docs/auth/login-password-ui-audit.md` (este arquivo)
2. 🔧 Adicionar `recuperarSenha()` ao `authService.ts`
3. 🔧 `/login` — show/hide + link "Esqueci minha senha"
4. 🔧 `/t/[slug]/login` — show/hide + link "Esqueci minha senha"
5. 🔧 `/definir-senha` — show/hide nos 2 campos de senha
6. 🔧 `/primeiro-acesso` — show/hide nos 2 campos de senha do admin
7. 🆕 Criar `/recuperar-senha` (solicitar reset por email)
8. ✅ Criar `docs/auth/password-recovery-ui.md`
