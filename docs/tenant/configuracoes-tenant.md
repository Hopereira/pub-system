# Configurações do Tenant — Visão Geral

## Objetivo

Seção de configurações para o admin do tenant, organizada no sidebar do dashboard, reaproveitando toda infraestrutura existente.

## Rotas Frontend

| Rota | Descrição | Permissão |
|------|-----------|-----------|
| `/dashboard/admin/empresa` | Dados da empresa (existente) | ADMIN |
| `/dashboard/admin/configuracoes/slug` | Slug e URL pública | ADMIN |
| `/dashboard/admin/configuracoes/backup` | Exportação manual de dados JSON | ADMIN |
| `/dashboard/admin/configuracoes/midias` | Gestão de mídias/fotos | ADMIN |

## Endpoints Backend

| Método | Rota | Descrição |
|--------|------|-----------|
| `GET` | `/empresa` | Dados da empresa |
| `POST` | `/empresa` | Criar empresa |
| `PATCH` | `/empresa/:id` | Atualizar empresa |
| `GET` | `/empresa/slug` | Retorna slug atual e URL pública |
| `PATCH` | `/empresa/slug` | Atualiza slug com validação |
| `GET` | `/tenant/me/export` | Exporta dados do tenant em JSON |
| `GET` | `/tenant/me/media` | Lista mídias do tenant com status de uso |
| `DELETE` | `/tenant/me/media/:mediaId` | Remove mídia órfã |

## Organização no Sidebar

Links adicionados (somente ADMIN):

```
Empresa
Slug e URL Pública
Exportação de dados
Mídias e Fotos
```

## Regras de Acesso

- Apenas `Cargo.ADMIN` pode acessar todas as rotas de configuração.
- Todos os endpoints são protegidos por `JwtAuthGuard` + `RolesGuard`.
- Isolamento por `tenantId` extraído do JWT (`req.user.tenantId`).
- Nenhum dado de outro tenant é exposto.

## Implementação

### Backend
- `EmpresaController` — novos endpoints `GET /empresa/slug` e `PATCH /empresa/slug`
- `TenantSettingsModule` — módulo dedicado para export e media
- `TenantSettingsController` — rotas `GET /tenant/me/export`, `GET /tenant/me/media`, `DELETE /tenant/me/media/:mediaId`
- `TenantSettingsService` — lógica de exportação, listagem de mídias e remoção segura

### Frontend
- `tenantSettingsService.ts` — chamadas BFF para os novos endpoints
- Páginas: `slug/page.tsx`, `backup/page.tsx`, `midias/page.tsx`
- Sidebar: links adicionados com isolamento por role

## O que NÃO foi criado

- ❌ Nenhum sistema de storage paralelo
- ❌ Nenhuma migration ou alteração de schema
- ❌ Nenhum restore ou importação
- ❌ Nenhum dump SQL
- ❌ Nenhum backup de arquivos ou objetos de storage
- ❌ Nenhuma exposição de dados de outros tenants
