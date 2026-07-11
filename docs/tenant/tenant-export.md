# Exportação manual de dados JSON do tenant

## Endpoint

```
GET /tenant/me/export?type=empresa|cardapio|operacional|all
```

- **Autenticação:** JWT obrigatório
- **Role:** ADMIN
- **Formato de resposta:** JSON

## Tipos de Exportação

| `type` | Dados incluídos |
|--------|-----------------|
| `empresa` | Dados da empresa (nome, CNPJ, endereço, slug) |
| `cardapio` | Produtos, categorias, preços e ambientes |
| `operacional` | Funcionários (sem senha), mesas, eventos, páginas de evento |
| `all` | Dados suportados acima consolidados |

## Estrutura da Resposta

```json
{
  "exportedAt": "2026-05-10T08:00:00.000Z",
  "tenantId": "uuid",
  "type": "all",
  "empresa": [
    {
      "id": "uuid",
      "nomeFantasia": "Bar do Zé",
      "razaoSocial": "ZE DA SILVA LTDA",
      "cnpj": "12345678000199",
      "endereco": "Rua das Flores, 123",
      "telefone": "(21) 99999-0000",
      "slug": "bar-do-ze",
      "ativo": true
    }
  ],
  "cardapio": {
    "ambientes": [...],
    "produtos": [...]
  },
  "operacional": {
    "funcionarios": [...],
    "mesas": [...],
    "eventos": [...],
    "paginasEvento": [...]
  }
}
```

## Segurança

### O que NUNCA é exportado

- Senhas ou hashes de senha (`senha`, `passwordHash`)
- Refresh tokens ou access tokens
- Secrets de API de pagamentos
- Dados de outros tenants
- Chaves internas do sistema

### Auditoria

Cada exportação gera um `AuditLog` com:
- `action: AuditAction.EXPORT`
- `entityName: TenantExport`
- `tenantId`
- `description: "Exportação de dados: tipo=..."`

### Filtragem por Tenant

Todos os repositórios consultados usam `{ where: { tenantId } }` para garantir que apenas dados do tenant autenticado sejam retornados.

## Frontend

Página: `/dashboard/admin/configuracoes/backup`

- Exibida no menu como **Exportação de dados**
- 4 botões de exportação (empresa, cardápio, operacional, consolidação dos dados suportados)
- Download automático do JSON com nome `pubsystem-export-{tipo}-{data}.json`
- Feedback visual de loading e sucesso/erro
- O arquivo deve ser armazenado pelo próprio administrador em local seguro

## Não implementado nesta fase

- Importação / restore de dados
- Exportação CSV
- Dump SQL
- Backup técnico por tenant
- Backup de arquivos ou objetos de storage
- Agendamento automático de backup
