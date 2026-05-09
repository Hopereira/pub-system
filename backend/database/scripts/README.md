# Scripts SQL - Database

## ⚠️ ATENÇÃO

**NUNCA execute scripts SQL sem autorização do DBA ou líder técnico.**

Esta pasta contém scripts SQL organizados por categoria. Todos os scripts aqui são **referências** e devem ser validados antes de execução.

## 📁 Estrutura

### `manual/`
Scripts operacionais que requerem intervenção manual.

**Exemplos:**
- Criação de usuário admin inicial
- Correções pontuais aprovadas
- Inserts de dados de configuração

**Regras:**
- Sempre fazer backup antes de executar
- Testar em staging primeiro
- Documentar data e responsável

### `hotfix/`
Correções urgentes aplicadas em produção.

**Exemplos:**
- Correções de dados críticos
- Ajustes de segurança imediatos
- Fixes que não podem esperar próxima release

**Regras:**
- Todo hotfix deve ser transformado em migration posteriormente
- Documentar motivo da urgência
- Revisar código antes de aplicar

### `maintenance/`
Scripts de diagnóstico, verificação e manutenção.

**Exemplos:**
- SELECTs de diagnóstico
- Verificações de integridade
- Scripts de teste

**Regras:**
- São apenas consultas (SELECT)
- Seguros para executar a qualquer momento
- Não alteram dados (read-only)

### `legacy/`
Scripts antigos de schema (CREATE, ALTER, DROP).

**⚠️ ATENÇÃO ESPECIAL:**
- **NÃO execute** sem verificar se já foi aplicado
- **NÃO mova** para migrations sem análise
- **CONSULTE** o registro em `docs/database/sql-scripts-registry.md`

**Processo para scripts schema:**
1. Verificar no banco se alteração já existe
2. Se já existe: mover para `legacy/applied/`
3. Se não existe: avaliar se vira migration TypeORM
4. Se obsoleto: mover para `legacy/obsolete/`

## 🔒 Segurança

### Antes de Executar Qualquer Script

- [ ] Backup do banco de dados
- [ ] Revisão do código SQL
- [ ] Teste em ambiente de staging
- [ ] Aprovação do líder técnico
- [ ] Janela de manutenção (se necessário)

### Proibido

- ❌ Executar scripts de `legacy/` sem validação
- ❌ Rodar `DELETE` ou `DROP` sem WHERE cláusula
- ❌ Aplicar scripts de teste em produção
- ❌ Modificar estrutura sem migration TypeORM

## 📋 Registro de Scripts

Consulte o registro completo em:
```
docs/database/sql-scripts-registry.md
```

## 🆘 Emergência

Se executou um script por engano:

1. **Não entre em pânico**
2. Identifique o script executado
3. Verifique se há backup disponível
4. Contate o DBA imediatamente
5. Documente o ocorrido no incident log

## 📞 Contatos

- DBA/Líder Técnico: [adicionar contato]
- Canal de emergência: [adicionar canal]

---

**Última atualização:** 2026-05-09
