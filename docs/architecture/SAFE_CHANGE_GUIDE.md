# Guia de Mudanças Seguras — Pub System

> Para qualquer desenvolvedor ou assistente de IA que modifica este repositório.
> Siga este guia para garantir que produção nunca quebre.

---

## Princípio Base

**Sempre prefira mudanças aditivas.** Adicionar é seguro. Remover ou renomear é arriscado.

---

## 1. Antes de Qualquer Mudança

### Checklist de investigação

```
[ ] Leu docs/IDE_MASTER_PROMPT.md?
[ ] Verificou se o que vai criar já existe?
[ ] Identificou todos os arquivos que importam o que vai mudar?
[ ] Entendeu o impacto nos testes existentes?
[ ] Confirmou que não vai alterar migrations já executadas?
```

### Busca de referências

```bash
# Antes de renomear/mover/deletar qualquer arquivo:
# Grep por nome do arquivo, classe, função, constante

# Exemplo: antes de mexer em TenantGuard
grep -r "TenantGuard" backend/src --include="*.ts"
grep -r "TenantGuard" backend/src --include="*.spec.ts"
```

---

## 2. Mudanças de Schema (Banco de Dados)

### Regra absoluta
```
NUNCA alterar migrations existentes.
SEMPRE criar nova migration para qualquer mudança de schema.
```

### Fluxo correto

```bash
# 1. Mudar a entidade TypeORM
# 2. Gerar migration automática
cd backend
npm run typeorm:migration:generate -- src/database/migrations/DescricaoDaMudanca

# 3. REVISAR o arquivo gerado (cuidado com DROP TABLE/COLUMN desnecessários)
# 4. Testar localmente
npm run typeorm:migration:run

# 5. Verificar que o schema está como esperado
docker exec pub-postgres psql -U pubuser -d pubsystem -c "\d nome_tabela"

# 6. Commitar entidade + migration juntos
```

### Mudanças que exigem cuidado especial

| Mudança | Risco | Mitigação |
|---------|-------|-----------|
| Renomear coluna | Alto — quebra queries e código | Criar nova coluna + migrar dados + deprecar antiga |
| DROP COLUMN | Alto — perda de dados | Nullify primeiro, drop em migration posterior |
| Adicionar NOT NULL | Médio — falha se há dados null | Usar default ou migrar dados antes |
| Adicionar índice | Baixo | Seguro, apenas performance |
| Adicionar coluna nullable | Baixo | Seguro |

---

## 3. Mudanças no Backend (NestJS)

### Novo endpoint

```typescript
// 1. DTO de request/response com validação
// 2. Controller com @Get/@Post e guards corretos
// 3. Service com lógica de negócio
// 4. Teste unitário

// Para rotas multi-tenant (padrão):
// - JwtAuthGuard + TenantGuard são aplicados globalmente
// - Não precisa de decorator especial

// Para rotas públicas:
@Public()
@SkipTenantGuard()
@Get('public-endpoint')

// Para Super Admin (cross-tenant):
@SkipTenantGuard()
@Get('super-admin/algo')
// Verificar cargo no handler
```

### Modificar endpoint existente

```
NUNCA quebrar o contrato de resposta de endpoints existentes.
Se precisar mudar a resposta: criar novo endpoint versionado (/v2/).
Manter o antigo por compatibilidade retroativa.
```

### Modificar um Service existente

```
1. Não alterar assinaturas de métodos públicos sem verificar todos os callers
2. Verificar se o método é usado em testes — atualizar os testes
3. Verificar se é injetado como dependência em outros módulos
```

### Adicionar nova entidade

```typescript
// 1. Estender TenantAwareEntity (obrigatório para dados por tenant)
@Entity('nome_tabela')
export class MinhaEntidade extends TenantAwareEntity {
  // tenantId já vem do TenantAwareEntity
}

// 2. Registrar no módulo correto
TypeOrmModule.forFeature([MinhaEntidade])

// 3. Migration para criar a tabela
// 4. Se for usada em SuperAdminService, registrar no tenant.module.ts também
```

---

## 4. Mudanças no Frontend (Next.js)

### Nova página em (protected)/

```typescript
// src/app/(protected)/nova-rota/page.tsx
// O layout.tsx pai já garante autenticação
// Usar useAuth() para verificar role se necessário
```

### Novo componente

```typescript
// Verificar se já existe algo similar em:
// - src/components/ui/          (primitivos)
// - src/components/shared/      (compartilhados)
// - src/components/<domínio>/   (específicos)
```

### Modificar serviço existente

```typescript
// NUNCA remover métodos existentes de src/services/
// Apenas adicionar novos ou modificar internamente
// Verificar onde o método é chamado com grep
grep -r "nomeDoMetodo" frontend/src --include="*.tsx" --include="*.ts"
```

### Mudanças de rota

```
- Renomear rota = quebra links, bookmarks e cache do Cloudflare
- Se necessário: criar redirect em next.config.ts
- Nunca remover rota sem redirect
```

---

## 5. Mudanças de Infraestrutura

### docker-compose.micro.yml

```
NUNCA mudar sem testar localmente com:
docker compose -f docker-compose.micro.yml config

Mudanças de porta exigem atualização no Nginx.
```

### Nginx

```bash
# Sempre testar antes de aplicar
sudo nginx -t
# Só então
sudo nginx -s reload
```

### Variáveis de Ambiente

```
Adicionar nova variável:
1. Adicionar em .env.example com valor padrão e comentário
2. Adicionar em env.micro.example (produção)
3. Documentar em docs/deploy/DEPLOYMENT_GUIDE.md
4. Validar no app.module.ts (Joi schema)
5. Atualizar ci.yml se necessário
```

### Migrations em Produção

```bash
# ANTES de fazer deploy com nova migration:
1. Verificar que o backup de hoje foi feito
   GET /super-admin/backups/status

2. Rodar migration em staging primeiro (CI faz isso)

3. Em produção, as migrations rodam automaticamente no start:
   npm run start:prod = node dist/src/run-migrations.js && node dist/src/main
```

---

## 6. O que NUNCA fazer

```
✗ synchronize: true no TypeORM (destrói schema em produção)
✗ Alterar ou renomear migrations existentes
✗ Remover colunas sem deprecar antes
✗ Commit de .env com senhas reais
✗ Commit de gcs-credentials.json
✗ Remover TenantGuard de endpoints que precisam de isolamento
✗ Fazer DROP TABLE sem migration de rollback
✗ Mudar JWT_SECRET sem invalidar todos os tokens
✗ Remover endpoint sem verificar se o frontend ainda usa
✗ Renomear arquivo crítico sem atualizar todos os imports
```

---

## 7. Validação Obrigatória Antes de Commitar

```bash
# Backend
cd backend
npx tsc --noEmit              # Zero erros de TypeScript
npm test -- --passWithNoTests  # Todos os testes passando

# Frontend  
cd frontend
npx tsc --noEmit              # Zero erros de TypeScript

# Build completo (opcional mas recomendado para mudanças grandes)
cd backend && npm run build
cd frontend && npm run build
```

---

## 8. Arquivos de Alto Risco (mudança com atenção máxima)

| Arquivo | Por que é crítico |
|---------|------------------|
| `backend/src/main.ts` | Configura toda a aplicação NestJS |
| `backend/src/app.module.ts` | Define todos os módulos e configurações globais |
| `backend/src/database/data-source.ts` | Config do TypeORM CLI — path de migrations |
| `backend/src/common/tenant/tenant-rls.middleware.ts` | RLS e isolamento de dados |
| `backend/src/common/tenant/guards/tenant.guard.ts` | Extração do tenantId |
| `backend/src/auth/auth.service.ts` | Login, JWT, refresh tokens |
| `frontend/src/middleware.ts` | Controle de acesso de todas as rotas |
| `frontend/src/services/api.ts` | Interceptors de JWT — toda a comunicação HTTP |
| `.github/workflows/ci.yml` | Pipeline de deploy em produção |
