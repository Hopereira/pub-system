e n---
description: Regra de Ouro — consultar docs antes de qualquer ação no pub-system
---

# Regra de Ouro — Pub System

---

## ORDEM OBRIGATÓRIA DE QUALQUER MUDANÇA

Antes de qualquer alteração em código, configuração, banco, documentação operacional ou infraestrutura, siga sempre esta ordem:

1. **Primeiro audita**
   - Leia documentação relevante.
   - Compare documentação com código real.
   - Levante evidências antes de concluir.

2. **Depois decide**
   - Defina o comportamento desejado.
   - Registre divergências entre regra, código e produto.
   - Se houver ambiguidade com risco, pergunte antes de alterar.

3. **Depois mede impacto**
   - Identifique módulos, rotas, telas, banco, tenants, plano/features, auth e deploy afetados.
   - Classifique risco P0/P1/P2 quando aplicável.
   - Planeje rollback ou contenção para mudanças sensíveis.

4. **Depois altera**
   - Faça mudança cirúrgica, reversível e coerente com o padrão existente.
   - Não misture refatoração não solicitada.
   - Não sobrescreva alterações de terceiros.

5. **Depois valida regressão**
   - Rode testes, build, lint ou validação manual compatível com o risco.
   - Verifique fluxos relacionados, não apenas o caminho feliz.
   - Documente qualquer teste não executado e o motivo.

6. **Depois deploy**
   - Só faça deploy após validação e checklist operacional.
   - Respeite as regras de CI/CD, VM Oracle, Docker, banco e rollback.
   - Confirme o estado final e registre evidências.

Essa ordem prevalece sobre qualquer impulso de "corrigir direto". Se uma etapa não puder ser cumprida, registre explicitamente a limitação antes de avançar.

---

## REGRA FUNDAMENTAL — EXECUTE SEMPRE ANTES DE QUALQUER AÇÃO

### PASSO 1 — LEIA OS DOCUMENTOS

Antes de responder, corrigir ou sugerir qualquer coisa:
- Leia **todos** os arquivos dentro de `docs/` e de todas as suas subpastas.
- Nenhuma suposição é permitida antes dessa leitura.
- Se um documento estiver desatualizado ou incompleto, sinalize — mas ainda assim leia tudo.

### PASSO 2 — ANALISE O CÓDIGO ATUAL

- Leia o código-fonte relevante ao que está sendo trabalhado.
- Nunca faça correções com base em memória ou suposição — use o que está escrito.
- Se houver conflito entre documentação e código, aponte o conflito antes de agir.

### PASSO 3 — VERIFIQUE O ESTADO ONLINE (PRODUÇÃO)

Antes de qualquer correção em ambiente de publicação (pub system):
- Confirme que o sistema está online e funcionando antes de intervir.
- Nunca presuma o estado — verifique.
- Se não for possível verificar, avise explicitamente antes de prosseguir.

### DURANTE A CORREÇÃO

- Seja cauteloso. Em caso de dúvida, pergunte antes de agir.
- Nunca sobrescreva sem antes confirmar o impacto.
- Documente brevemente o que foi alterado e por quê.
- Prefira mudanças cirúrgicas e reversíveis.

### ATENÇÃO CONTÍNUA

- Preste atenção em cada detalhe — pequenos erros em pub causam grandes problemas.
- Se identificar algo suspeito fora do escopo, sinalize antes de continuar.
- Mantenha-se atento durante toda a sessão, não apenas no início.

---

**ANTES de qualquer mudança de código, configuração ou infraestrutura, siga esta ordem:**

## 1. Consultar documentação existente

Verificar nesta ordem:

1. `docs/sessions/` — relatórios das sessões mais recentes (mais atualizado)
2. `docs/current/` — arquitetura, segurança, permissões, troubleshooting, env vars
3. `docs/architecture/` — multi-tenant, infraestrutura, sistema atual
4. `docs/infra/` — deploy-vm, cloudflare, backup
5. `docs/audits/` — auditorias de banco, infra e multi-tenant

## 2. Se não encontrar na documentação → verificar no código

```
backend/src/           → lógica de negócio, guards, services
backend/src/common/    → tenant, guards, interceptors
docker-compose.micro.yml → configuração de produção
.github/workflows/ci.yml → pipeline CI/CD
```

## 3. Se ainda não tiver clareza → perguntar ao usuário

Nunca assumir. Sempre perguntar se:
- O comportamento esperado não está documentado
- O código contradiz a documentação
- A mudança pode afetar produção sem rollback fácil

---

## Convenção de Sessões

Cada sessão de trabalho deve gerar um relatório em:
```
docs/sessions/YYYY-MM-DD/RELATORIO_SESSAO.md
```

Padrão observado (ver `docs/2026-04-01/`, `docs/2026-04-02/`, `docs/sessions/2026-04-04/`, `docs/sessions/2026-05-22/`):

| Seção | Conteúdo |
|-------|---------|
| Objetivo / Situação Inicial | O que estava quebrado / o que era pedido |
| Diagnóstico | Root cause identificado, com evidências (logs, código) |
| Documentação Consultada | Quais docs foram lidos antes de agir |
| Arquivos Modificados | Tabela: arquivo → tipo de mudança → justificativa |
| Testes Realizados | Tabela: teste → resultado |
| Commits da Sessão | Hash → mensagem |
| Estado Final | O que está funcionando após a sessão |
| Risco Residual / Próximas Ações | O que ainda está pendente |

## Convenção de Branches

```
docs/sessao-YYYY-MM-DD    → relatório e docs de uma sessão
fix/descricao-curta        → correção de bug
feat/descricao-curta       → nova funcionalidade
chore/descricao-curta      → manutenção (limpeza, CI, deps)
```

---

## Regras Críticas de Infraestrutura

Extraídas de `docs/sessions/2026-04-04/` e `docs/architecture/infrastructure.md`:

1. **Arquivo único de produção:** `docker-compose.micro.yml` (raiz). Nunca criar compose fora da raiz.
2. **Rede Docker:** Sempre declarar `networks` explicitamente com `name:` fixo. Nunca confiar na rede `default`.
3. **Volume do banco:** `infra_postgres_data` com `external: true`. Nunca apagar sem backup.
4. **Deploy parcial:** Usar `--no-deps --force-recreate backend`. Nunca recriar o postgres no deploy automático.
5. **CI/CD:** Nunca usar `continue-on-error: true` no step de deploy.
6. **Build Docker:** A VM Oracle tem 1GB RAM — `docker build` com `npm install` mata o Docker daemon por OOM. **Nunca fazer build na VM.** Build SEMPRE no runner do CI (7GB RAM), enviar imagem via `docker save | gzip | ssh ... gunzip | docker load`.
7. **`docker system prune`:** NUNCA usar `--volumes` em produção — derruba o postgres. Usar apenas `docker image prune -af` + `docker builder prune -af`.
8. **Rede Docker corrompida:** Se backend não alcança postgres (`EHOSTUNREACH`), recriar a rede: `docker network rm pub-network && docker network create pub-network && docker network connect --alias postgres pub-network pub-postgres`. O alias `postgres` é obrigatório (o container se chama `pub-postgres`, não `postgres`).
9. **`gcs-credentials.json`:** Deve ser um **arquivo** em `~/pub-system/gcs-credentials.json`. Se virar diretório (bug de rsync/bundle), o backend não sobe. Recriar com `sudo rm -rf` + `echo '{}' > gcs-credentials.json`.
10. **Git no servidor:** O servidor Oracle **não tem acesso ao GitHub** (sem credenciais SSH). Nunca usar `git pull` no deploy. Usar `git bundle` criado no runner e enviado via `scp`.
11. **SSH Broken Pipe:** Operações longas via SSH (docker load, npm install) quebram com `client_loop: send disconnect`. Sempre usar `-o ServerAliveInterval=30 -o ServerAliveCountMax=20`.
12. **`.env` na VM:** O arquivo `~/pub-system/.env` **não está no git** e deve existir na VM. Se sumir, recriar a partir das variáveis do container: `docker inspect pub-backend --format '{{range .Config.Env}}{{println .}}{{end}}'`.
13. **Disco da VM:** Monitorar uso. Build cache Docker cresce sem limite. Limpar periodicamente: `docker builder prune -af`. Logs journald limitados a 200MB: `journalctl --vacuum-size=200M`.

## ⚠️ Regras de Sessão Multi-Usuário (Frontend) — NÃO QUEBRAR

> **Bug já causado 2x. Leia antes de tocar em `AuthContext.tsx`, `api.ts` ou qualquer rota BFF de auth.**

### Invariante crítica

O `access_token` DEVE ser mantido no `sessionStorage['access_token']` em paralelo com o estado React.

**Por quê:** o `refresh_token` httpOnly cookie é compartilhado entre todas as abas do mesmo subdomínio.
Se `restoreSession()` chamar `/auth/refresh` automaticamente, **todas as abas recebem o JWT do último login**,
independente de qual usuário estava naquela aba.

### Regras

| Evento | Ação obrigatória |
|--------|-----------------|
| Login bem-sucedido | `sessionStorage.setItem('access_token', token)` |
| Refresh transparente (interceptor 401) | `sessionStorage.setItem('access_token', novoToken)` |
| Logout | `sessionStorage.removeItem('access_token')` |
| `restoreSession()` no boot | Ler `sessionStorage['access_token']` → se válido, usar → se ausente/expirado → **NÃO chamar `/auth/refresh`** → pedir login |
| Interceptor 401 em `api.ts` | Se `sessionStorage['access_token']` existe → redirecionar `/login` (NÃO refresh global) |

### O que NÃO fazer

- ❌ Remover o `sessionStorage.setItem` do `AuthContext` por "segurança" ou "hardening"
- ❌ Chamar `refreshToken()` automaticamente no `restoreSession()` sem verificar `sessionStorage` primeiro
- ❌ Usar `localStorage` (persiste entre abas, não resolve o isolamento)

**Histório:** remoção feita em sprint de hardening (cookies httpOnly) → quebrou multi-sessão → revertido em `9272727` (2026-04-30).

---

## 🚨 Invariante Crítica — Bearer Header vs Cookie (adicionado 2026-05-07)

### O Problema
O cookie httpOnly `access_token` é **compartilhado entre todas as abas** do mesmo domínio.
Se o sistema depender apenas do cookie para autenticação, o último login sobrescreve
a identidade de todas as abas anteriores (ex: cozinheiro loga → admin perde acesso).

### A Solução (3 camadas obrigatórias)

| Camada | Implementação |
|--------|--------------|
| **Frontend `api.ts`** | Ler `sessionStorage['access_token']` e enviar como `Authorization: Bearer` header |
| **BFF Proxy** | Verificar `request.headers.get('authorization')` primeiro — só extrair do cookie se NÃO existir |
| **Backend `jwt.strategy.ts`** | Priorizar `ExtractJwt.fromAuthHeaderAsBearerToken()` sobre `req.cookies['access_token']` |

### Checklist de Code Review (para qualquer mudança em auth)

- [ ] `api.ts` interceptor envia `Authorization` header com token do `sessionStorage`?
- [ ] BFF proxy NÃO sobrescreve header `Authorization` existente?
- [ ] Backend `jwt.strategy` extrai Bearer ANTES de olhar o cookie?
- [ ] O cookie só é usado como **fallback** (requisições sem header, ex: SSR, WebSocket)?

### O que NUNCA fazer

- ❌ Depender apenas de `withCredentials: true` (cookie compartilhado entre abas)
- ❌ Extrair token do cookie no BFF proxy sem verificar header Authorization primeiro
- ❌ Priorizar cookie sobre Bearer no backend (`jwtFromRequest` ordem errada)
- ❌ Remover o `Authorization` header do `api.ts` por "hardening" ou "simplificação"

**Histório:** regressão em 2026-05-07 — código removido do `api.ts` por "segurança", quebrou isolamento multi-aba → corrigido nesta sessão.

---

## Regras de Multi-Tenant

Extraídas de `docs/current/`, `docs/architecture/multi-tenant.md`, `docs/2026-04-01/`, `docs/2026-04-02/`:

1. **Campo correto:** `tenantId` (não `empresaId` que é legado).
2. **SUPER_ADMIN:** `tenantId = null` — bypassa `TenantGuard` e `FeatureGuard`.
3. **Queries globais:** Usar `rawRepository` para operações sem filtro de tenant (ex: `isFirstAccess`).
4. **Resolução de slug:** Usar `createQueryBuilder` com `addSelect('empresa.tenant_id')` — não `findOne` com `select` restritivo.
5. **Subdomínios reservados:** `www`, `api`, `app`, `admin`, `mail`, `smtp` não são slugs de tenant.
6. **Rotas `@Public()` nunca usam `BaseTenantRepository` diretamente:** Qualquer chamada a `find`, `findOne`, `createQueryBuilder`, `findAndCount` de um `BaseTenantRepository` em rota pública lança `ForbiddenException`. Usar sempre `rawRepository` com filtro explícito ou retornar resultado global (para entidades de domínio global como `Cliente`). Ver `docs/sessions/2026-04-30/RELATORIO_SESSAO.md` §12.

## Regras do Módulo Garçom (atualizado 2026-04-30)

1. **Pontos de entrega:** GARCOM usa `getPontosEntregaAtivosPublic` → `GET /pontos-entrega/publicos/ativos`. NUNCA `getPontosEntregaAtivos` → `GET /pontos-entrega/ativos` (bloqueado por `FeatureGuard` em plano FREE).
2. **Busca de clientes:** `GET /clientes/buscar` é **protegido** (requer JWT — ADMIN/GERENTE/CAIXA) e usa `clienteRepository.createQueryBuilder` com filtro de tenant automático. **NÃO usar `@Public()` nem `rawRepository` nesta rota** — causaria vazamento de dados cross-tenant. Rota `GET /clientes/by-cpf` é pública pois CPF é único globalmente (para criação de comanda pública).
3. **ambienteId do GARCOM:** Campo `nullable: true`. Sempre associar `ambienteId` ao criar funcionário GARCOM. O frontend usa `getAmbientes()` como fallback se o campo estiver vazio.
4. **Rotas corretas do garçom:**
   - Dashboard → `/garcom`
   - Mapa Visual → `/garcom/mapa-visual`
   - Novo Pedido → `/garcom/novo-pedido`
   - Pedidos Prontos → `/dashboard/operacional/pedidos-prontos`
   - QR Code → `/garcom/qrcode-comanda`
5. **Respostas de API → setState:** Sempre usar guard `Array.isArray(data) ? data : (data?.data ?? [])` ao armazenar respostas de lista em estado React.

## 🚨 Regras Anti-Vazamento de Dados (adicionado 2026-05-01 — P0)

> **Dois incidentes reais em produção. NÃO repetir.**

### Incidente 1 — Dados placeholder hardcoded em páginas frontend

**O que aconteceu:** A página `/caixa/clientes/page.tsx` foi criada com dados fictivos hardcoded (`João Silva`, `Maria Santos`, `Pedro Oliveira`) que sempre apareciam, simulando vazamento de dados reais de outros tenants.

**Regra:** **NUNCA** usar dados hardcoded em páginas que exibem informações de clientes, comandas, pedidos ou qualquer entidade tenant-scoped. Se a integração ainda não existe, use estado vazio (`[]`) ou skeleton de loading — nunca mock data.

### Incidente 2 — Rota `@Public()` usando `BaseTenantRepository` sem filtro

**O que aconteceu:** `GET /clientes/buscar` estava marcado `@Public()` e o service usava `rawRepository.createQueryBuilder` sem `WHERE tenantId`. Resultado: qualquer requisição (sem auth) retornava clientes de **todos os tenants**.

**Regra:** Ao criar ou revisar qualquer rota:

| Tipo de rota | Repositório permitido | Obrigatório |
|---|---|---|
| `@Public()` | `rawRepository` com filtro explícito de `tenantId` | OU retorno global justificado (ex: by-cpf) |
| Autenticada sem `@Public` | `BaseTenantRepository` (filtro automático) | `JwtAuthGuard` + `RolesGuard` |
| SUPER_ADMIN | Qualquer (bypasssa guards) | N/A |

**Nunca combinar:** `@Public()` + `BaseTenantRepository.createQueryBuilder()` (lança ForbiddenException) nem `@Public()` + `rawRepository` sem filtro de tenant (vaza dados).

### Incidente 3 — Tabela `plans` no banco desincronizada com `PLAN_FEATURES` hardcoded

**O que aconteceu:** A tabela `plans` no banco de produção tinha `eventos` e `clientes` no plano FREE, contrariando o `PLAN_FEATURES` em `plan-features.service.ts`. O frontend mostrava features desbloqueadas que deveriam estar bloqueadas.

**Regra:** A **fonte da verdade de features é a tabela `plans` no banco**. O hardcoded `PLAN_FEATURES` é apenas fallback. Após qualquer mudança no `plan-features.service.ts`, executar:
```sql
-- Verificar consistência:
SELECT code, features FROM plans ORDER BY code;
```
Se divergente, o seed deve ser re-executado ou o banco atualizado manualmente. O `DatabaseSeedService` deve sempre refletir o `PLAN_FEATURES` atual.

---

## Regras de Plan Features & Limits (atualizado 2026-04-19)

Sistema de controle de funcionalidades e limites por plano SaaS (FREE, BASIC, PRO, ENTERPRISE).

### Arquitetura — 3 camadas de proteção

1. **Backend Controller** — `@RequireFeature(Feature.X)` + `FeatureGuard`
   - Bloqueia a rota inteira se o plano do tenant não inclui a feature
   - Controllers protegidos: `EventoController`, `PontoEntregaController`, `ClienteController`, `AvaliacaoController`, `AnalyticsController`, `PedidoAnalyticsController`, `MedalhaController`, `TurnoController`
   - SUPER_ADMIN bypassa automaticamente

2. **Backend Service** — `requireLimitForTenant(tenantId, limitType, currentCount)`
   - Verifica limites numéricos antes de `create()` (mesas, produtos, funcionários, ambientes, eventos)
   - Busca limites do banco (`plans` table) com fallback para `PLAN_LIMITS` hardcoded
   - Lança `ForbiddenException` com `error: 'PLAN_LIMIT_REACHED'` e payload estruturado
   - Services protegidos: `MesaService`, `ProdutoService`, `FuncionarioService`, `AmbienteService`, `EventoService`

3. **Frontend Page** — `<FeatureGate feature={Feature.X}>`
   - Bloqueia renderização da página e mostra prompt de upgrade
   - Páginas protegidas: `agenda-eventos` (EVENTOS), `pontos-entrega` (PONTOS_ENTREGA), `relatorios` (ANALYTICS)
   - `paginas-evento` usa `CARDAPIO_DIGITAL` (feature básica, FREE) — é cardápio digital com QR Code, **diferente** de `EVENTOS` (couvert/agenda, BASIC+)
   - Sidebar já mostra cadeado 🔒 em links de features indisponíveis

### Regras importantes

- **Fonte da verdade dos limites:** tabela `plans` no banco (editável pelo SUPER_ADMIN via Gestão de Planos)
- **Fallback:** constante `PLAN_LIMITS` em `plan-features.service.ts` (sincronizada com seed)
- **Frontend fallback:** `PLAN_FALLBACK` em `usePlanFeatures.tsx` (FREE: 5 mesas, 2 func, 30 prod, 1 amb)
- **Erro 403 no frontend:** interceptor em `api.ts` detecta `PLAN_LIMIT_REACHED` e emite evento `plan-limit-reached`; componente `PlanLimitToast` mostra toast com botão "Ver planos"
- **Novo módulo/feature:** adicionar `@RequireFeature` no controller, `requireLimitForTenant` no service (se tem limite), e `<FeatureGate>` na página frontend
