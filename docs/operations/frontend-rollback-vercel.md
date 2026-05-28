# Frontend Rollback Vercel

**Operações de Emergência — Rollback do Frontend Next.js**

---

## Quando Fazer Rollback do Frontend

Execute rollback do frontend quando:

- ✅ Página de login quebra para todos os usuários
- ✅ Super Admin fica inacessível
- ✅ Dashboard não carrega (erro 500 ou tela branca)
- ✅ Build quebrou em produção (assets não carregam)
- ✅ Deploy frontend causou quebra sistêmica

**Importante:** O frontend na Vercel é independente do backend. Um rollback de frontend pode resolver problemas de UI sem afetar dados ou API.

---

## Opção 1: Rollback via Dashboard Vercel (Recomendado)

### Passo a Passo

1. **Acessar Dashboard**
   - URL: https://vercel.com/dashboard
   - Projeto: `pub-system-frontend` (ou nome do seu projeto)

2. **Navegar para Deployments**
   - Menu lateral: "Deployments"
   - Lista de todos os deployments recentes

3. **Identificar Deployment Saudável**
   - Procurar deployment antes do problema
   - Verificar coluna "Status" deve ser "Ready" ✓
   - Verificar "Domains" deve mostrar URLs de preview

4. **Validar Preview**
   - Click na URL de preview (ex: `https://pub-system-frontend-abc123.vercel.app`)
   - Testar:
     - `/login` carrega?
     - `/super-admin` acessível?
     - Tenant demo funciona?

5. **Promover para Produção**
   - Click nos três pontos "..." do deployment saudável
   - Selecionar "Promote to Production"
   - Confirmar na caixa de diálogo

6. **Validar Produção**
   - Aguardar 30-60 segundos (propagação CDN)
   - Testar URLs:
     - `https://app.pubsystem.com.br/login`
     - `https://app.pubsystem.com.br/super-admin`

---

## Opção 2: Rollback via CLI Vercel

### Pré-requisitos

```bash
# Instalar Vercel CLI (se não tiver)
npm i -g vercel

# Login
vercel login
```

### Comandos de Rollback

```bash
# Listar deployments recentes
vercel list

# Saída esperada:
# deployments found for pub-system-frontend [1s]
# └──────┬────────────────────────────────────┬───────────────┬────────────────┐
#   Age  │ Deployment                         │ State         │ Environment    │
# ├──────┼────────────────────────────────────┼───────────────┼────────────────┤
#   2m   │ https://pub-system-frontend-xyz789 │ ERROR         │ Production     │
#   1h   │ https://pub-system-frontend-abc123 │ READY         │ Production     │
#   3h   │ https://pub-system-frontend-def456 │ READY         │ Production     │
# └──────┴────────────────────────────────────┴───────────────┴────────────────┘

# Promover deployment anterior
vercel promote https://pub-system-frontend-abc123

# Ou usando ID
vercel promote abc123
```

### Automação de Emergência

```bash
#!/bin/bash
# rollback-frontend.sh — Rollback rápido para deployment anterior

PROJECT="pub-system-frontend"

# Listar e pegar o segundo deployment mais recente (último estável)
DEPLOYMENT_URL=$(vercel list $PROJECT --meta | grep "https://" | head -2 | tail -1 | awk '{print $1}')

echo "Promovendo $DEPLOYMENT_URL para produção..."
vercel promote $DEPLOYMENT_URL --yes

echo "Validando..."
sleep 30
curl -sSf https://app.pubsystem.com.br/login > /dev/null && echo "✓ Login OK" || echo "✗ Login FAIL"
```

---

## Opção 3: Rollback via Git (Revert)

Se o problema é um commit específico no repositório:

```bash
# Local
# Reverter último commit



git revert HEAD --no-edit
git push origin main

# Reverter commit específico
git revert <commit-hash> --no-edit
git push origin main
```

**Atenção:** O Vercel faz deploy automático no push para `main`. Use com cuidado!

---

## Validação Pós-Rollback

### Checklist Frontend

1. **Login Page**
   ```bash
   curl -sSf https://app.pubsystem.com.br/login > /dev/null && echo "✓ Login OK"
   ```

2. **Super Admin**
   ```bash
   curl -sSf https://app.pubsystem.com.br/super-admin > /dev/null && echo "✓ Super Admin OK"
   ```

3. **Tenant Demo**
   - Abrir `https://app.pubsystem.com.br/login`
   - Fazer login com credenciais de teste
   - Verificar dashboard carrega

4. **API Connection**
   - Verificar se frontend consegue chamar API
   - Network tab: nenhum 500 nas requisições

### E2E Smoke Test (Se disponível)

```bash
# No projeto frontend
export PLAYWRIGHT_BASE_URL="https://app.pubsystem.com.br"
npm run test:e2e:public-smoke
```

---

## Cenários Específicos

### Cenário 1: Build Quebrado (Tela Branca)

**Sintomas:**
- Página branca
- Console mostra erros de JavaScript
- Assets 404

**Rollback:**
1. Identificar último deployment com build verde ✓
2. Promover para produção
3. Investigar erro de build em staging

### Cenário 2: API Integration Quebrada

**Sintomas:**
- Login funciona mas dashboard não carrega
- Erros 500 nas chamadas API
- Dados não aparecem

**Rollback:**
1. Verificar se backend está saudável primeiro
2. Se backend OK: rollback frontend
3. Se backend quebrado: rollback backend (não frontend)

### Cenário 3: Super Admin Inacessível

**Sintomas:**
- `/super-admin` retorna 403 ou 500
- Outras páginas funcionam

**Rollback:**
1. Verificar se é problema de permissão (backend)
2. Se página quebrada visualmente: rollback frontend
3. Se erro de API: verificar backend

---

## Prevenção

### Preview Deployments

Sempre testar em preview antes de merge:

```bash
# Push para branch cria preview automaticamente
git checkout -b feature/nova-funcionalidade
# ... commits ...
git push origin feature/nova-funcionalidade

# Vercel gera URL de preview
# https://pub-system-frontend-git-feature-x.vercel.app
```

### Production Protection

Configurar no Vercel Dashboard:

1. **Project Settings** → **Git** → **Production Branch Protection**
   - Habilitar "Require pull requests"
   - Requerer 1 review antes de merge

2. **Deployments** → **Deployment Protection**
   - Habilitar "Wait for successful build"

### Smoke Tests no CI

```yaml
# .github/workflows/ci.yml
- name: E2E Smoke Test (Production URLs)
  run: |
    cd frontend
    npm run test:e2e:public-smoke
  env:
    PLAYWRIGHT_BASE_URL: ${{ vars.PRODUCTION_URL }}
```

---

## Integração com Backend Rollback

### Se Ambos Quebrarem

1. **Prioridade:** Backend primeiro
   ```bash
   # 1. Rollback backend (ZD2)
   ssh ubuntu@134.65.248.235 "bash ~/pub-system/scripts/rollback-global.sh --force"
   
   # 2. Validar backend
   curl -s https://api.pubsystem.com.br/health | jq .
   
   # 3. Rollback frontend (Vercel)
   vercel promote <deployment-saudavel>
   
   # 4. Validar integração
   npm run test:e2e:critical-smoke
   ```

2. **Independência:** Frontend pode ser rollbackado sem tocar backend

3. **Coordenação:** Comunicar equipe sobre rollbacks simultâneos

---

## Logs e Monitoramento

### Vercel Logs

```bash
# Stream de logs em tempo real
vercel logs pub-system-frontend --production

# Logs de erro específicos
vercel logs pub-system-frontend --production --level=error
```

### Dashboard Analytics

- **Overview**: Taxa de erro, performance
- **Web Analytics**: Core Web Vitals
- **Speed Insights**: Performance por rota

---

## Referências

| Recurso | URL/Comando |
|---------|-------------|
| Vercel Dashboard | https://vercel.com/dashboard |
| Produção | https://app.pubsystem.com.br |
| Deployments | https://vercel.com/[team]/[project]/deployments |
| Logs | `vercel logs [project] --production` |
| CLI Docs | https://vercel.com/docs/cli |

---

## Contatos

| Função | Contato |
|--------|---------|
| Vercel Support | support@vercel.com |
| Status Page | https://www.vercel-status.com/ |
| Internal On-Call | on-call@pubsystem.com.br |

---

**Última atualização:** 2026-05-28  
**Versão:** ZD2  
**Próxima revisão:** Trimestral ou após incidente
