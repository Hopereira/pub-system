# Correção CI/CD — Staging `/tmp/repo.bundle` inválido

**Data:** 26/05/2026  
**Status:** ✅ CONCLUÍDO  
**Tipo:** Hotfix de Infraestrutura CI/CD  
**Prioridade:** P0 — Deploy staging bloqueado  
**Commit:** `fix(ci): correção deploy bundle seguro`

---

## 1. Resumo

O deploy para staging está falhando com erro:
```text
fatal: '/tmp/repo.bundle' does not appear to be a git repository
fatal: Could not read from remote repository.
```

Este erro ocorre porque o workflow de deploy tem falhas de segurança na sequência de operações, permitindo que o cleanup de imagens rode ANTES da validação do bundle, e não valida o bundle antes de usá-lo.

---

## 2. Evidências do Erro

**Log do GitHub Actions (Deploy Staging):**
```text
🚀 Deploying backend to staging...
Deleted Images:
... (191MB de imagens apagadas)
Filesystem      Size  Used Avail Use% Mounted on
/dev/sda1       145G   35G  110G  25% /
fatal: '/tmp/repo.bundle' does not appear to be a git repository
fatal: Could not read from remote repository.
Error: Process completed with exit code 128.
```

**Problema crítico identificado:** O `docker image prune -af` rodou ANTES da falha do bundle. Se o deploy falhar após esse ponto, não há imagens antigas para rollback.

---

## 2.5 Erro Seguinte — `git bundle verify` na VM

Após a primeira correção (commit `b32f3a43`), novo erro apareceu:

```text
🔎 Validando bundle na VM...
error: need a repository to verify a bundle
❌ Bundle inválido na VM!
```

**Causa:** `git bundle verify` requer estar dentro de um repositório Git. O workflow executava o comando em `~/pub-system/deploy/` que não é um repo Git.

**Solução aplicada:**
- Trocar `git bundle verify` por `git bundle list-heads` (funciona fora de repo)
- Adicionar clone temporário do bundle como validação forte
- Verificar existência de diretórios `backend/` e `frontend/` no clone

---

## 3. Diagnóstico

### 3.1 Auditoria do Workflow (`.github/workflows/ci.yml`)

| Item | Resultado | Localização |
|------|-----------|-------------|
| Onde o bundle é criado? | `/tmp/repo.bundle` | Linha 345: `git bundle create /tmp/repo.bundle HEAD main` |
| Qual comando cria o bundle? | `git bundle create /tmp/repo.bundle HEAD main` | Linha 345 |
| O bundle é validado no runner? | ❌ NÃO | Falta `git bundle verify` |
| O bundle é enviado por scp? | ✅ SIM | Linha 346: `scp ... /tmp/repo.bundle` |
| O caminho remoto é /tmp/repo.bundle? | ✅ SIM | Linha 346 e 349 |
| O deploy valida bundle na VM? | ❌ NÃO | Não há `git bundle verify` antes do `git fetch` |
| O cleanup roda antes da validação? | ✅ SIM (CRÍTICO) | Linhas 339-342: `docker image prune` roda antes do bundle ser usado |
| A VM tenta usar GitHub? | ✅ SIM (scripts/deploy.sh:183) | `git pull origin main` que vai falhar |
| Existe risco de deploy quebrar depois de apagar imagem? | ✅ SIM | Cleanup antes de validação é perigoso |

### 3.2 Causa Raiz

**Fator 1 — Ordem insegura de operações:**
```yaml
# Linhas 339-342 (CLEANUP PERIGOSO)
ssh $SSH_OPTS $SSH_USER@$SSH_HOST \
  "docker image prune -af 2>/dev/null || true; ..."

# Linhas 344-352 (BUNDLE SEM VALIDAÇÃO)
git bundle create /tmp/repo.bundle HEAD main
scp $SSH_OPTS /tmp/repo.bundle $SSH_USER@$SSH_HOST:/tmp/repo.bundle
ssh $SSH_OPTS $SSH_USER@$SSH_HOST \
  "git fetch /tmp/repo.bundle main:refs/remotes/bundle/main ..."  # ❌ Sem verify antes
```

**Fator 2 — Não há fallback se bundle falhar:**
- O bundle é criado mas não validado antes do envio
- Na VM, o bundle é usado diretamente sem verificar se é válido
- Se o bundle estiver corrompido/vazio, as imagens já foram apagadas

**Fator 3 — Risco de git pull na VM:**
- O `scripts/deploy.sh` faz `git pull origin main` (linha 183)
- A VM Oracle não tem credenciais GitHub SSH
- Isso vai falhar se tentar executar manualmente

---

## 4. Plano de Correção

### 4.1 Objetivos

1. ✅ Validar bundle no runner antes de enviar
2. ✅ Usar caminho seguro na VM (`~/pub-system/deploy/repo.bundle`)
3. ✅ Validar bundle na VM antes de usar
4. ✅ Reordenar: validação → deploy → cleanup (só após sucesso)
5. ✅ Remover risco de `git pull` na VM (usar apenas bundle)
6. ✅ Adicionar logs de diagnóstico

### 4.2 Alterações no Workflow

#### A. Criar Bundle com Validação (Runner)
```bash
# ANTES (linha 345):
git bundle create /tmp/repo.bundle HEAD main

# DEPOIS:
echo "📦 Creating git bundle..."
git rev-parse --short HEAD
git status --short

rm -f /tmp/repo.bundle

git bundle create /tmp/repo.bundle HEAD main

echo "🔎 Verifying bundle on runner..."
test -s /tmp/repo.bundle
git bundle verify /tmp/repo.bundle
ls -lh /tmp/repo.bundle
sha256sum /tmp/repo.bundle
```

#### B. Enviar para Caminho Seguro na VM
```bash
# ANTES (linha 346):
scp $SSH_OPTS /tmp/repo.bundle $SSH_USER@$SSH_HOST:/tmp/repo.bundle

# DEPOIS:
# Preparar diretório seguro
ssh $SSH_OPTS $SSH_USER@$SSH_HOST '
  set -Eeuo pipefail
  mkdir -p ~/pub-system/deploy
  rm -f ~/pub-system/deploy/repo.bundle.tmp
'

# Enviar com extensão .tmp primeiro (atômico)
scp $SSH_OPTS /tmp/repo.bundle $SSH_USER@$SSH_HOST:~/pub-system/deploy/repo.bundle.tmp

# Validar e renomear (swap atômico)
ssh $SSH_OPTS $SSH_USER@$SSH_HOST '
  set -Eeuo pipefail
  test -s ~/pub-system/deploy/repo.bundle.tmp
  git bundle verify ~/pub-system/deploy/repo.bundle.tmp
  mv ~/pub-system/deploy/repo.bundle.tmp ~/pub-system/deploy/repo.bundle
  ls -lh ~/pub-system/deploy/repo.bundle
'
```

#### C. Usar Bundle Validado na VM
```bash
# ANTES (linhas 348-352):
"cd ~/pub-system && \
 git fetch /tmp/repo.bundle main:refs/remotes/bundle/main 2>&1 && \
 git reset --hard refs/remotes/bundle/main && \
 echo Codigo-atualizado-para: \$(git rev-parse HEAD) && \
 rm -f /tmp/repo.bundle"

# DEPOIS:
"cd ~/pub-system && \
 set -Eeuo pipefail && \
 BUNDLE=\"\$HOME/pub-system/deploy/repo.bundle\" && \
 echo \"📂 Usando bundle: \$BUNDLE\" && \
 test -s \"\$BUNDLE\" && \
 git bundle verify \"\$BUNDLE\" && \
 git fetch \"\$BUNDLE\" main:refs/remotes/bundle/main && \
 git reset --hard refs/remotes/bundle/main && \
 echo \"✅ Código atualizado para: \$(git rev-parse HEAD)\""
```

#### D. Reordenar Cleanup (só após sucesso)
```bash
# ANTES: Cleanup no início do deploy (perigoso)
# Linhas 339-342: docker image prune -af (RODA ANTES)

# DEPOIS: Cleanup só após health check passar
# Mover para após "Verify deployment health" (linha 459)
```

---

## 5. Checklist de Segurança do Deploy

| Requisito | Status | Como Verificar |
|-----------|--------|----------------|
| Não usa `git pull` na VM | 🔄 Corrigir | Bundle apenas, sem remote origin |
| Não faz build pesado na VM | ✅ OK | Build no runner, `docker load` na VM |
| Não usa `docker system prune --volumes` | ✅ OK | Usa apenas `docker image prune` |
| Não recria Postgres | ✅ OK | Usa `--no-deps --force-recreate backend` |
| Usa SSH keepalive | ✅ OK | Já tem `-o ServerAliveInterval=30` |
| Valida bundle antes de usar | 🔄 Corrigir | Adicionar `git bundle verify` |
| Cleanup reordenado | 🔄 Corrigir | Mover para após health check |
| Health check antes de cleanup | 🔄 Corrigir | Validar deploy antes de limpar |

---

## 6. Testes a Executar

### 6.1 Antes de Commitar
```bash
# Validar workflow/yaml
git diff -- .github/workflows/ci.yml

# Validar sintaxe do workflow
act -l  # ou verificar no GitHub

# Backend
cd backend
npm run build
npm test

# Frontend
cd frontend
npx tsc --noEmit
npm run build
```

### 6.2 Após Commitar (CI)
| Job | Critério de Sucesso |
|-----|---------------------|
| Backend tests | Passar sem erros |
| Frontend build | Compilar sem erros |
| Deploy staging | Bundle criado, validado, enviado, deploy OK |
| Health check | HTTP 200 em `/health` |
| Smoke test | Passar ou não bloquear |

---

## 7. Rollback em Caso de Falha

Se a correção falhar, o workflow já tem um step de rollback (linhas 470-487):
```yaml
- name: Rollback on failure
  if: failure()
  run: |
    ssh ... "cd ~/pub-system && bash scripts/rollback.sh --force"
```

⚠️ **Atenção:** O `rollback.sh` depende da imagem `pub-backend:latest` existir. Se o `docker image prune -af` rodar antes e falhar, não haverá imagem para rollback.

---

## 8. Arquivos a Modificar

| Arquivo | Alteração | Prioridade |
|---------|-----------|------------|
| `.github/workflows/ci.yml` | Reordenar deploy, adicionar validação de bundle | P0 |

---

## 9. Resultado Final

**Commits:**
- `9b257054` — `fix(ci): corrigir validação de bundle na VM` (correção do list-heads)
- `b32f3a43` — `fix(ci): correção deploy bundle seguro` (correção inicial)
- `d01728d9` — `docs(ci): atualizar relatório de correção do deploy bundle`

### Checklist de Correção — Status

| Requisito | Status | Evidência |
|-----------|--------|-----------|
| Workflow cria bundle de forma explícita | ✅ SIM | Step `Create and validate Git bundle` adicionado |
| Bundle é validado no runner com `git bundle verify` | ✅ SIM | Linhas 314-315 do ci.yml |
| Bundle é enviado para a VM por scp | ✅ SIM | Linha 371: `scp ... ~/pub-system/deploy/repo.bundle.tmp` |
| Bundle é validado na VM antes de ser usado | ✅ SIM | Linhas 384-402: `list-heads` + clone temporário |
| Caminho usado é o mesmo caminho validado | ✅ SIM | `$HOME/pub-system/deploy/repo.bundle` consistente |
| VM não usa `git pull` | ✅ SIM | Usa apenas `git fetch` do bundle |
| VM não tenta acessar GitHub diretamente | ✅ SIM | Sem remote origin, apenas bundle |
| Cleanup roda após health check | ✅ SIM | Step `Post-deploy cleanup` após `Verify deployment health` |
| Não existe `docker system prune --volumes` | ✅ SIM | Usa apenas `docker image prune -af` |
| Deploy usa `--no-deps --force-recreate backend` | ✅ SIM | Linha 447 do ci.yml |
| Postgres não é recriado | ✅ SIM | Apenas `docker run` do backend, sem tocar postgres |
| Health check passa antes de cleanup | ✅ SIM | Ordem: deploy → health → cleanup |
| Logs mostram tamanho e hash do bundle | ✅ SIM | `ls -lh` e `sha256sum` no runner |

### 9.1 Fluxo do Novo Deploy

```
1. Create and validate Git bundle
   ├─ Criar /tmp/repo.bundle (HEAD + main)
   ├─ test -s (não vazio?)
   ├─ git bundle verify (válido?)
   └─ sha256sum (registrar hash)

2. Deploy Backend to Oracle VM
   ├─ Preparar diretório ~/pub-system/deploy/
   ├─ Enviar repo.bundle.tmp (atômico)
   ├─ Validar na VM: list-heads + clone temporário + test dirs
   ├─ Swap atômico: mv .tmp → .bundle (só se validado)
   ├─ Atualizar código: git fetch + reset --hard
   ├─ Enviar imagem Docker
   └─ Reiniciar container backend

3. Verify deployment health
   └─ Loop: curl localhost:3000/health (15 tentativas)

4. Post-deploy cleanup ⚠️ SÓ RODA SE HEALTH PASSAR
   ├─ docker image prune -af (limpar imagens antigas)
   ├─ truncate logs
   └─ df -h

5. Post-deploy smoke test
```

### 9.2 Segurança do Deploy

| Regra | Status | Onde |
|-------|--------|------|
| Não usa `git pull` na VM | ✅ | Usa apenas bundle |
| Não faz build pesado na VM | ✅ | Build no runner, `docker load` na VM |
| Não usa `docker system prune --volumes` | ✅ | Usa `docker image prune -af` apenas |
| Não recria Postgres | ✅ | Deploy parcial do backend apenas |
| Usa SSH keepalive | ✅ | `-o ServerAliveInterval=30` em todos os SSH |
| Valida bundle antes de usar | ✅ | `git bundle verify` no runner e na VM |
| Cleanup reordenado com segurança | ✅ | Após health check |
| Deploy atômico | ✅ | .tmp → verify → mv |

---

## 10. Próximos Passos

1. **Monitorar próximo deploy:** Verificar se o workflow passa sem erros
2. **Verificar logs:** Confirmar que o bundle é criado, validado, enviado e usado corretamente
3. **Testar rollback:** Verificar se o `rollback.sh` funciona com a nova imagem

---

## 9. Resultado Esperado

Após a correção, o log do deploy deve mostrar:
```text
📦 Creating git bundle...
abc1234
🔎 Verifying bundle on runner...
-rw-r--r-- 1 runner docker 12M /tmp/repo.bundle
a1b2c3d4...  /tmp/repo.bundle
✅ Bundle validado no runner

📂 Enviando bundle para VM...
✅ Bundle recebido: 12M
✅ Bundle validado na VM

🚀 Deploying backend to staging...
... (deploy sem prune antes)

🔍 Checking deployment health...
Tentativa 1/15...
✅ Health check OK (localhost)

🧹 Cleanup pós-deploy...
Total reclaimed space: 191MB
✅ Backend deployed successfully
```

---

**Assinatura:** Cascade AI  
**Data:** 26/05/2026
