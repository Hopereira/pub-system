# LGPD — Checklist Operacional de Produção

**Data:** 2026-05-09  
**Fase:** 7 — Hardening LGPD

---

## Pré-Deploy

- [ ] Confirmar que migrations `1746960000000-CreateLegalTables` e `1746970000000-AddLegalIndexesAndColumns` foram executadas
- [ ] Verificar que `legal_documents` tem pelo menos 1 registro ativo por tipo
- [ ] Confirmar que `LEGAL_ACCEPTANCE_V2_ENABLED=false` (default seguro)
- [ ] Confirmar que `LEGAL_FORCE_REACCEPT=false` (default seguro)
- [ ] Confirmar que `EMAIL_ENABLED` está configurado corretamente
- [ ] Revisar `.env.micro.example` — todas as novas vars documentadas?

## Verificação das Tabelas

```sql
-- Verificar documentos legais ativos
SELECT type, version, is_active, effective_date FROM legal_documents ORDER BY type, effective_date DESC;

-- Verificar aceites registrados
SELECT document_type, document_version, COUNT(*) as total
FROM legal_acceptances
GROUP BY document_type, document_version
ORDER BY document_type;

-- Verificar solicitações LGPD abertas
SELECT request_type, status, COUNT(*) as total
FROM privacy_requests
GROUP BY request_type, status
ORDER BY status, request_type;

-- Verificar estrutura da tabela (colunas críticas)
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'legal_acceptances'
ORDER BY ordinal_position;
```

## Testes Funcionais por Cenário

### ✅ Login usuário antigo (sem aceite)
```
POST /auth/login { email, senha }
Esperado: 200 + JWT
```

### ✅ Login usuário novo (com aceite)
```
POST /auth/login { email, senha }
Esperado: 200 + JWT (aceite não afeta login)
```

### ✅ Versões vigentes
```
GET /legal/current-versions
Esperado: { termsVersion, privacyVersion, cookieVersion, forceReaccept: false }
```

### ✅ Solicitação LGPD
```
POST /privacy-requests
{ requestType: "access", name: "João", email: "joao@test.com" }
Esperado: 201 + protocol LGPD-XXXXXX
```

### ✅ Rate limit solicitações
```
POST /privacy-requests (6x em < 60s)
Esperado: 429 na 6ª tentativa
```

### ✅ Central de privacidade (frontend)
```
Acessa /central-de-privacidade
Preenche formulário + Envia
Esperado: protocolo exibido na tela
```

### ✅ Super admin auditando aceite
```
GET /admin/privacy-requests
Headers: Authorization: Bearer <ADMIN_TOKEN>
Esperado: lista de solicitações do tenant
```

### ✅ Onboarding com aceite (LEGAL_ACCEPTANCE_V2_ENABLED=true)
```
POST /registro { ..., acceptedTerms: true, acceptedPrivacy: true, acceptedTermsVersion: "1.0" }
Esperado: 201 + aceite salvo em legal_acceptances
```

### ✅ Onboarding sem aceite (LEGAL_ACCEPTANCE_V2_ENABLED=true)
```
POST /registro { ..., acceptedTerms: false }
Esperado: 400 "É necessário aceitar os Termos de Uso..."
```

### ✅ Onboarding sem aceite (LEGAL_ACCEPTANCE_V2_ENABLED=false)
```
POST /registro { ... } (sem acceptedTerms)
Esperado: 201 (aceite não exigido, compatibilidade)
```

## Verificação de Logs Sensíveis

```bash
# Verificar se CPF aparece nos logs (não deve)
docker logs pub-backend 2>&1 | grep -i "cpf" | grep -v "masked\|MASKED\|\*\*\*"

# Verificar se senhas aparecem nos logs (não deve)
docker logs pub-backend 2>&1 | grep -i "senha\|password" | grep -v "bcrypt\|hash\|definida\|set"

# Verificar tokens completos (não deve — apenas primeiros 8 chars)
docker logs pub-backend 2>&1 | grep "ONBOARDING.*token=" | grep -v "MASKED"
```

## Monitoramento Contínuo

### Semanal
- [ ] Verificar solicitações LGPD abertas há mais de 10 dias (`GET /admin/privacy-requests?status=PENDING`)
- [ ] Verificar se há solicitações há mais de 14 dias sem resposta (prazo legal: 15 dias úteis)

### Mensal
- [ ] Verificar crescimento da tabela `legal_acceptances`
- [ ] Verificar crescimento da tabela `privacy_requests`
- [ ] Revisar se versões de documentos precisam ser atualizadas

### Por evento (nova versão de documento)
- [ ] Inserir novo registro em `legal_documents` com `is_active=true`
- [ ] Considerar ativar `LEGAL_FORCE_REACCEPT=true` com a nova versão
- [ ] Comunicar usuários via email
- [ ] Monitorar taxa de reaceite

## Playbook de Incidentes LGPD

### Solicitação de Exclusão Urgente
1. Verificar protocolo em `privacy_requests`
2. Atualizar status para `IN_PROGRESS` via `PATCH /admin/privacy-requests/:id/status`
3. Executar anonimização manual (dados do `clientes`, `funcionarios` conforme aplicável)
4. Atualizar status para `COMPLETED`
5. Registrar ação em `audit_logs`

### Vazamento de Dados Suspeito
1. Acionar DPO imediatamente
2. Preservar logs do período suspeito
3. Identificar tabelas afetadas
4. Notificar ANPD em até 72h se confirmado (Art. 48 LGPD)
5. Notificar titulares afetados

### Reativação Forçada de Aceite
```bash
# 1. Atualizar documento no banco
INSERT INTO legal_documents (type, version, title, is_active, effective_date)
VALUES ('TERMS_OF_USE', '2.0', 'Termos de Uso v2.0', true, now())
ON CONFLICT DO NOTHING;

# 2. Ativar flag (redeploy ou hot-reload)
LEGAL_FORCE_REACCEPT=true
LEGAL_FORCE_REACCEPT_TERMS_VERSION=2.0

# 3. Verificar endpoint
curl https://api.pubsystem.com.br/legal/current-versions
```

## Contacts

| Papel | Responsável |
|-------|-------------|
| DPO | dpo@pubsystem.com.br |
| ANPD | https://www.gov.br/anpd |
| Suporte LGPD | Protocolo via `/central-de-privacidade` |
