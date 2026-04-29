# Relatório de Sessão — 2026-04-29

**Data:** 29 de Abril de 2026  
**Status final:** ✅ Concluído

---

## 1. Situação Inicial

Três demandas encadeadas nesta sessão:

1. **Email de boas-vindas (continuação do Sprint 7):** Confirmar que as variáveis SMTP para o Resend estavam corretamente injetadas na Oracle VM via CI/CD. A sessão anterior havia implementado o template do email e o token de setup de senha, mas as variáveis de ambiente `EMAIL_ENABLED`, `SMTP_*` e `FRONTEND_URL` ainda não estavam no `.env` de produção.

2. **Bug de DNS ao deletar tenant:** Ao deletar um tenant, o registro DNS do subdomínio (`slug.pubsystem.com.br`) **não era removido** do Cloudflare. O método `deleteSubdomain()` existia em `CloudflareDnsService`, mas nunca era chamado em `SuperAdminService.deleteTenant()` ou `hardDeleteTenant()`.

3. **Variáveis Cloudflare ausentes no CI:** Depois de corrigir o bug de DNS, detectou-se que `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ZONE_ID` também não eram injetadas no `.env` da VM pelo pipeline, tornando o `CloudflareDnsService` sempre desabilitado em produção.

---

## 2. Documentação Consultada

| Documento | Informação relevante |
|-----------|---------------------|
| `docs/current/ENV_VARS.md` | Variáveis existentes — confirmou ausência de SMTP e Cloudflare no CI |
| `docs/infra/cloudflare.md` | Arquitetura DNS Cloudflare — confirmou registros A por tenant |
| `.github/workflows/ci.yml` | Script de deploy SSH — identificou ponto de injeção do `.env` |
| `docs/sessions/CONVENCAO.md` | Convenção de relatórios de sessão |

---

## 3. Diagnóstico

### 3.1 Variáveis SMTP ausentes na VM

O CI já possuía um bloco `set_env()` que injetava variáveis no `~/pub-system/.env` da VM, mas as variáveis de email e Cloudflare simplesmente não estavam listadas nele nem nos `env:` do step de deploy.

**Root cause:** O bloco de injeção foi criado inicialmente apenas para variáveis de infraestrutura (banco, JWT). As variáveis de email do Sprint 7 e as de Cloudflare do Sprint 4 nunca foram adicionadas ao pipeline.

### 3.2 DNS não removido ao deletar tenant

```typescript
// super-admin.service.ts ANTES — deleteTenant()
await this.tenantRepository.save(tenant);
this.logger.log(`🗑️ Tenant ${tenant.slug} marcado como INATIVO`);
return { success: true, message: `Tenant ${tenant.nome} deletado com sucesso` };
// CloudflareDnsService nunca chamado aqui ❌
```

O `CloudflareDnsService` já era injetado em `TenantProvisioningService` (para criar DNS ao provisionar), mas **não** estava injetado em `SuperAdminService`. Portanto, ao deletar um tenant, o subdomínio permanecia ativo no Cloudflare indefinidamente.

### 3.3 CloudflareDnsService sempre disabled em produção

O serviço verifica `!!(this.apiToken && this.zoneId)` no construtor. Sem as vars no `.env` da VM, `this.enabled` era sempre `false` — criação e remoção de DNS não funcionavam em produção.

---

## 4. Correções Aplicadas

### 4.1 GitHub Secrets de email adicionados ao CI

**Arquivo:** `.github/workflows/ci.yml`

Adicionado ao bloco `env:` do step de deploy:
```yaml
EMAIL_ENABLED: ${{ secrets.EMAIL_ENABLED }}
SMTP_HOST: ${{ secrets.SMTP_HOST }}
SMTP_PORT: ${{ secrets.SMTP_PORT }}
SMTP_USER: ${{ secrets.SMTP_USER }}
SMTP_PASS: ${{ secrets.SMTP_PASS }}
SMTP_FROM: ${{ secrets.SMTP_FROM }}
FRONTEND_URL: ${{ secrets.FRONTEND_URL }}
```

Adicionado ao script `set_env()` de injeção no `.env` da VM:
```bash
[ -n '$EMAIL_ENABLED' ] && set_env EMAIL_ENABLED '$EMAIL_ENABLED'
[ -n '$SMTP_HOST' ]     && set_env SMTP_HOST     '$SMTP_HOST'
[ -n '$SMTP_PORT' ]     && set_env SMTP_PORT     '$SMTP_PORT'
[ -n '$SMTP_USER' ]     && set_env SMTP_USER     '$SMTP_USER'
[ -n '$SMTP_PASS' ]     && set_env SMTP_PASS     '$SMTP_PASS'
[ -n '$SMTP_FROM' ]     && set_env SMTP_FROM     '$SMTP_FROM'
[ -n '$FRONTEND_URL' ]  && set_env FRONTEND_URL  '$FRONTEND_URL'
```

O script `set_env()` usa `sed -i` para **atualizar** linhas existentes ou `echo >>` para **adicionar** linhas novas — nunca apaga o restante do `.env`.

### 4.2 GitHub Secrets Cloudflare adicionados ao CI

**Arquivo:** `.github/workflows/ci.yml`

Mesma abordagem: adicionado ao `env:` e ao script de injeção:
```yaml
CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
CLOUDFLARE_ZONE_ID: ${{ secrets.CLOUDFLARE_ZONE_ID }}
```

```bash
[ -n '$CLOUDFLARE_API_TOKEN' ] && set_env CLOUDFLARE_API_TOKEN '$CLOUDFLARE_API_TOKEN'
[ -n '$CLOUDFLARE_ZONE_ID' ]   && set_env CLOUDFLARE_ZONE_ID   '$CLOUDFLARE_ZONE_ID'
```

### 4.3 Bug DNS ao deletar tenant — injeção de CloudflareDnsService

**Arquivo:** `backend/src/common/tenant/services/super-admin.service.ts`

**Import adicionado:**
```typescript
import { CloudflareDnsService } from './cloudflare-dns.service';
```

**Constructor atualizado:**
```typescript
constructor(
  // ... repositórios existentes ...
  private readonly dataSource: DataSource,
  private readonly cloudflareDnsService: CloudflareDnsService, // ← NOVO
) {}
```

**`deleteTenant()` — soft delete — após marcar INATIVO:**
```typescript
const dnsRemoved = await this.cloudflareDnsService.deleteSubdomain(tenant.slug);
if (dnsRemoved) {
  this.logger.log(`🌐 DNS removido: ${tenant.slug}.pubsystem.com.br`);
} else {
  this.logger.warn(`⚠️ DNS não removido para ${tenant.slug} (Cloudflare não configurado)`);
}
```

**`hardDeleteTenant()` — após deletar o tenant do banco (passo 9):**
```typescript
// 10. Remover DNS no Cloudflare (best effort)
const dnsRemoved = await this.cloudflareDnsService.deleteSubdomain(tenant.slug);
deletedData['dns'] = dnsRemoved;
```

Em ambos os casos a remoção é **best effort** — falha registra `warn` mas não bloqueia a operação.

> **Nota de injeção:** `CloudflareDnsService` já era exportado pelo `TenantModule` (global), portanto **não foi necessário alterar `tenant.module.ts`** — o NestJS DI já o disponibiliza para `SuperAdminService` automaticamente.

---

## 5. GitHub Secrets configurados manualmente

O usuário cadastrou os seguintes secrets em **github.com/Hopereira/pub-system → Settings → Secrets → Actions**:

| Secret | Descrição |
|--------|-----------|
| `EMAIL_ENABLED` | `true` |
| `SMTP_HOST` | `smtp.resend.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | `resend` |
| `SMTP_PASS` | API Key do Resend |
| `SMTP_FROM` | `Pub System <noreply@pubsystem.com.br>` |
| `FRONTEND_URL` | `https://pubsystem.com.br` |
| `CLOUDFLARE_API_TOKEN` | Token com permissão "Edit zone DNS" |
| `CLOUDFLARE_ZONE_ID` | Zone ID de `pubsystem.com.br` |

> **Atenção:** `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ZONE_ID` ainda precisam ser obtidos no painel Cloudflare e cadastrados no GitHub caso ainda não tenham sido.

---

## 6. Commits da Sessão

| Hash | Mensagem |
|------|----------|
| `a254038` | `ci: injetar vars de email (Resend) no .env da VM via GitHub Secrets durante deploy` |
| `ebadbf0` | `ci: trigger deploy para aplicar secrets de email (Resend)` |
| `ac7b671` | `fix: deletar DNS do Cloudflare ao remover tenant (soft e hard delete)` |
| `948e91d` | `ci: injetar CLOUDFLARE_API_TOKEN e CLOUDFLARE_ZONE_ID no .env da VM via GitHub Secrets` |

---

## 7. Estado Final

| Funcionalidade | Status |
|----------------|--------|
| Email de boas-vindas com plano + link "Definir Minha Senha" | ✅ Implementado (Sprint 7) |
| Vars SMTP injetadas no `.env` da VM pelo CI | ✅ Funcional após próximo deploy |
| DNS criado automaticamente ao provisionar novo tenant | ✅ Funcional (requer CLOUDFLARE_* secrets) |
| DNS removido automaticamente ao deletar tenant (soft e hard) | ✅ Corrigido nesta sessão |
| Vars Cloudflare injetadas no `.env` da VM pelo CI | ✅ Funcional após próximo deploy |

---

## 8. Risco Residual / Próximas Ações

- **`CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ZONE_ID`** precisam ser cadastrados como GitHub Secrets se ainda não foram. Sem eles, o `CloudflareDnsService` permanece disabled e DNS não é criado/removido automaticamente.
- **Tenants já existentes** que foram deletados antes desta correção podem ter registros DNS órfãos no Cloudflare. Recomenda-se auditoria manual via painel Cloudflare.
- **Teste end-to-end:** Cadastrar um novo tenant após o deploy e verificar: (1) email recebido com link "Definir Minha Senha", (2) subdomínio `slug.pubsystem.com.br` acessível, (3) ao deletar o tenant via Super Admin, confirmar remoção do DNS no painel Cloudflare.
