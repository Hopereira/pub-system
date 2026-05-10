# resolved-duplicates — Duplicatas Resolvidas na Fase 3C

**Data:** 2026-05-09  
**Fase:** 3C — Consolidação de Migrations  

---

## O que são estes arquivos?

Dois arquivos que compartilhavam o timestamp `1760100000000`:

| Arquivo | Hash MD5 | Conteúdo |
|---------|----------|---------|
| `1760100000000-AddForeignKeysToFuncionarios.ts` | `7B9FCFDA` | FK para empresa_id em funcionarios |
| `1760100000000-AddMissingColumnsFromOldMigrations.ts` | `E5F6FC5E` | Colunas de timestamps em itens_pedido |

## Por que foram movidos aqui?

- Ambos estavam em `migrations_backup/` (pasta congelada desde 2026-05-09)
- **Nenhum dos dois está registrado no banco de produção** (confirmado na Fase 3B)
- O timestamp `1760100000000` aparecia duplicado, causando alerta no script de verificação
- O conteúdo é **diferente** entre os dois (não são cópias um do outro)

## Risco

🟢 **Baixo** — Nenhum destes arquivos está na pasta oficial nem no banco.  
Mover para cá não afeta produção em absolutamente nada.

## Se precisar reverter

```bash
# Mover de volta para migrations_backup/
Move-Item resolved-duplicates/1760100000000-AddForeignKeysToFuncionarios.ts ../
Move-Item resolved-duplicates/1760100000000-AddMissingColumnsFromOldMigrations.ts ../
```

## Referência

- `docs/database/migration-production-comparison.md` — Fase 3B com dados reais do banco
- `docs/database/migration-consolidation-plan.md` — Plano de consolidação
