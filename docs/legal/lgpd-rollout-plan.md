# LGPD — Plano de Rollout

**Data:** 2026-05-09  
**Fase:** 7 — Hardening LGPD

---

## Princípios do Rollout

1. **Nunca bloquear login** — `LEGAL_FORCE_REACCEPT` não afeta `POST /auth/login`.
2. **Gradual** — Feature flags permitem ativar funcionalidades isoladamente.
3. **Backward compatible** — Tenants e usuários antigos nunca quebram.
4. **Sem migration destrutiva** — Apenas ADD COLUMN / ADD INDEX.
5. **Rollback em < 5 min** — Basta mudar feature flags no `.env`.

---

## Fases do Rollout

### Fase 0 — Estado Atual (Concluído)
**Status:** ✅ Produção

- Tabelas `legal_documents`, `legal_acceptances`, `cookie_preferences`, `privacy_requests` existem
- `LEGAL_ACCEPTANCE_V2_ENABLED=false` — aceite **não** é salvo no cadastro
- `LEGAL_FORCE_REACCEPT=false` — sem exigência de reaceite
- Central de Privacidade funcional (`POST /privacy-requests`)
- Super admin lista/atualiza solicitações

---

### Fase 1 — Ativar Registro de Aceite no Onboarding
**Pré-requisito:** Verificar que tabela `legal_acceptances` existe e migration executada.  
**Risco:** Baixo — não bloqueia cadastro em caso de falha (try/catch).

```bash
# .env backend
LEGAL_ACCEPTANCE_V2_ENABLED=true
```

```bash
# .env frontend
NEXT_PUBLIC_LEGAL_ACCEPTANCE_V2_ENABLED=true
```

**Efeito:**
- Novos cadastros exigem check dos checkboxes de Termos + Privacidade
- Aceites são registrados em `legal_acceptances` com versão, IP e user-agent
- Usuários antigos: zero impacto (login inalterado)

**Rollback:**
```bash
LEGAL_ACCEPTANCE_V2_ENABLED=false
NEXT_PUBLIC_LEGAL_ACCEPTANCE_V2_ENABLED=false
```

---

### Fase 2 — Publicar Versões Corretas dos Documentos
**Pré-requisito:** Fase 1 ativa.  
**Ação:** Atualizar a tabela `legal_documents` com versões corretas.

```sql
-- Executar no banco de produção (manualmente ou via script)
UPDATE legal_documents SET version = '1.1', effective_date = now()
WHERE type = 'TERMS_OF_USE' AND is_active = true;

-- OU inserir nova versão (mantém histórico)
INSERT INTO legal_documents (type, version, title, is_active, effective_date)
VALUES ('TERMS_OF_USE', '1.1', 'Termos de Uso v1.1', true, now())
ON CONFLICT (type, version) DO NOTHING;
```

**Verificação:**
```bash
curl https://api.pubsystem.com.br/legal/current-versions
# Deve retornar: { "termsVersion": "1.1", ... }
```

---

### Fase 3 — Ativar Reaceite para Documentos Atualizados
**Pré-requisito:** Fases 1 e 2 concluídas.  
**Risco:** Baixo — apenas exibe banner no frontend, login não é bloqueado.

```bash
# .env backend
LEGAL_FORCE_REACCEPT=true
LEGAL_FORCE_REACCEPT_TERMS_VERSION=1.1
LEGAL_FORCE_REACCEPT_PRIVACY_VERSION=1.0
```

**Implementação no Frontend (a fazer):**
1. Na inicialização do dashboard, consultar `GET /legal/current-versions`
2. Se `forceReaccept=true`, comparar `requiredTermsVersion` com a versão armazenada no perfil do usuário
3. Exibir banner de reaceite se necessário
4. Ao aceitar, chamar `PUT /users/me/legal-acceptance` (endpoint a criar) ou registrar via `saveLegalAcceptance`
5. Esconder banner após aceite

**Rollback:**
```bash
LEGAL_FORCE_REACCEPT=false
```

---

### Fase 4 — Persistir Cookie Preferences no Banco
**Status:** Planejado (sem data)  
**Pré-requisito:** Tabela `cookie_preferences` já existe.

**Ação:** Criar endpoint `POST /legal/cookie-consent` para persistir preferências de cookies.

```typescript
// Endpoint a criar
POST /legal/cookie-consent
{ essential: true, analytics: false, marketing: false, consentVersion: '1.0' }
```

**Benefício:** Consentimento auditável mesmo após limpeza de localStorage.

---

### Fase 5 — Endpoint de Auditoria de Aceites por Usuário
**Status:** Planejado (sem data)

**Ação:** Criar `GET /admin/legal-acceptances?userId=<id>` para super admins auditarem o histórico de aceites de um usuário.

---

## Considerações de Rollback

| Fase | Rollback |
|------|----------|
| 1 | `LEGAL_ACCEPTANCE_V2_ENABLED=false` (instantâneo) |
| 2 | `UPDATE legal_documents SET is_active=false WHERE version='1.1'` |
| 3 | `LEGAL_FORCE_REACCEPT=false` (instantâneo) |
| 4 | Remover endpoint (deploy) |
| 5 | Remover endpoint (deploy) |

---

## Impacto em Usuários Existentes

| Cenário | Fase 1 | Fase 2 | Fase 3 |
|---------|--------|--------|--------|
| Usuário antigo fazendo login | ✅ Sem impacto | ✅ | ✅ (banner, não bloqueia) |
| Usuário antigo sem aceite registrado | ✅ Sem impacto | ✅ | ✅ (banner opcional) |
| Novo usuário fazendo cadastro | ✅ Checkboxes obrigatórios | ✅ | ✅ |
| Super admin | ✅ Sem impacto | ✅ | ✅ |
| Onboarding V2 | ✅ Sem impacto | ✅ | ✅ |

---

## Comunicação aos Usuários

**Fase 1:** Nenhuma comunicação necessária (apenas novos cadastros).  
**Fase 2:** Notificar via email que os documentos foram atualizados (recomendado).  
**Fase 3:** Banner in-app + email informativo.
