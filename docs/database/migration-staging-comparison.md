# Relatório Comparativo: Migrations Repositório × Banco de STAGING

**Data da Coleta:** 2026-05-09 - Aguardando execução  
**Ambiente:** STAGING  
**Status:** ⏳ PENDENTE - Aguardando conexão com banco

---

## ⚠️ INSTRUÇÃO PARA COLETA

**Situação:** A porta 5432 do banco de produção (Oracle VM) **não está exposta publicamente** (correto por segurança). O PostgreSQL só é acessível internamente dentro do Docker.

### Método Correto: SSH → psql no container

#### Passo 1: SSH na VM Oracle

```bash
# No terminal do seu computador:
ssh oracle_user@134.65.248.235
```

#### Passo 2: Executar psql no container postgres

```bash
# Dentro da VM Oracle, execute:
docker exec -it pub-postgres psql -U postgres -d pub_system_db
```

#### Passo 3: Consultar tabela de migrations

```sql
-- Listar todas as migrations aplicadas, em ordem
SELECT 
    timestamp,
    name,
    CASE 
        WHEN timestamp::text ~ '^[0-9]+$' THEN to_timestamp(timestamp / 1000)::text
        ELSE '-'
    END AS applied_at_approx
FROM migrations
ORDER BY timestamp ASC;
```

#### Passo 4: Exportar resultado (opcional)

```bash
# Fora do psql, na VM Oracle:
docker exec -it pub-postgres psql -U postgres -d pub_system_db \
  -c "\COPY (SELECT timestamp, name FROM migrations ORDER BY timestamp) TO '/tmp/migrations.csv' CSV HEADER"

# Copiar para sua máquina:
scp oracle_user@134.65.248.235:/tmp/migrations.csv ./migrations-prod.csv
```

---

## 📋 Template para Preenchimento

Após executar o comando acima, preencha a tabela abaixo com os dados coletados:

### Migrations no Banco de STAGING

| # | Timestamp | Nome no Banco | Arquivo no Repo | Pasta | Hash | Status | Risco |
|---|-----------|---------------|-----------------|-------|------|--------|-------|
| 1 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| 2 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| 3 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| 4 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| 5 | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ | ⏳ |
| ... | ... | ... | ... | ... | ... | ... | ... |

### Legenda de Status

- ✅ **Aplicada + Oficial**: No banco E na pasta oficial
- ⚠️ **Aplicada + Fora**: No banco MAS em pasta congelada/backup
- ⏳ **Não Aplicada + Oficial**: Na pasta oficial MAS não no banco
- 🔴 **Duplicada**: Mesmo timestamp em múltiplas pastas
- ❓ **Órfã (Banco)**: No banco MAS não encontrada no repo
- ❓ **Órfã (Repo)**: No repo MAS não no banco

---

## 🔍 Verificação Especial: Duplicata 1746970000000

### Comando para Verificar

```bash
cd backend

# Calcular hash do arquivo na pasta oficial
Get-FileHash -Path "src/database/migrations/1746970000000-AddLegalIndexesAndColumns.ts" -Algorithm MD5

# Calcular hash do arquivo na pasta congelada (se existir)
Get-FileHash -Path "src/migrations/1746970000000-AddLegalIndexesAndColumns.ts" -Algorithm MD5
```

### Resultado Esperado

| Localização | Hash MD5 | Status |
|-------------|----------|--------|
| database/migrations/ | ⏳ CALCULAR | ⏳ Verificar |
| src/migrations/ | ⏳ CALCULAR | ⏳ Verificar |

**Se hashes IGUAIS:** Arquivos são idênticos → Remover duplicata em `src/migrations/`  
**Se hashes DIFERENTES:** Investigar qual versão está no banco

---

## 📊 Resumo (Preencher Após Coleta)

| Métrica | Valor |
|---------|-------|
| **Total de migrations no banco staging** | ⏳ |
| **Total no repositório** | 35 |
| **Aplicadas e na pasta oficial** | ⏳ |
| **Aplicadas mas em pasta congelada** | ⏳ |
| **Na pasta oficial mas NÃO aplicadas** | ⏳ |
| **Duplicatas detectadas** | ⏳ |
| **Órfãs (apenas no banco)** | ⏳ |
| **Órfãs (apenas no repo)** | ⏳ |

---

## 🎯 Recomendações (Preencher Após Análise)

### Prioridade 1: 🔴 URGENTE

1. 

### Prioridade 2: 🟡 ALTA

1. 

### Prioridade 3: 🟢 MÉDIA

1. 

---

## ✅ Checklist de Validação

- [ ] Conectado ao banco de staging
- [ ] Executado `npm run migration:check:prod`
- [ ] Tabela `migrations` consultada (SELECT apenas)
- [ ] Nenhuma migration executada
- [ ] Nenhum schema alterado
- [ ] Hashes MD5 calculados
- [ ] Duplicata 1746970000000 verificada
- [ ] Tabela comparativa preenchida
- [ ] Resumo atualizado
- [ ] Recomendações documentadas

---

## 🚀 Próximo Passo

Após preencher este relatório de **staging**:

1. Validar que staging está consistente
2. Executar mesmo processo em **produção**
3. Atualizar: `docs/database/migration-production-comparison.md`
4. Prosseguir para **Fase 3C** (correções)

---

**Template criado por:** IA - Fase 3B.1  
**Data:** 2026-05-09  
**Status:** ⏳ Aguardando dados do banco de staging

