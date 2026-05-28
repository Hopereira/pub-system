# ZD2 — Executar Validação na VM Oracle

**Data:** 28/05/2026  
**VM:** 134.65.248.235 (Oracle Cloud)  
**Chave:** D:\Ficando_rico\Projetos\private Key\key

---

## ⚠️ Problema de Conexão SSH

A conexão SSH da máquina Windows está com problemas de permissão de chave. **Execute os comandos diretamente na VM** via console Oracle Cloud ou outro terminal.

---

## Opção 1: Console Oracle Cloud (Recomendado)

1. Acesse: https://cloud.oracle.com/
2. Navegue para Compute → Instances
3. Selecione a VM "pub-system"
4. Clique em "Console Connection" ou "SSH" (via browser)

---

## Opção 2: Terminal Local Alternativo

### Git Bash (Windows)

```bash
# Copiar chave para local adequado
cp "/d/Ficando_rico/Projetos/private Key/key" ~/.ssh/oracle_key
chmod 600 ~/.ssh/oracle_key

# Conectar
ssh -i ~/.ssh/oracle_key ubuntu@134.65.248.235
```

### WSL (Windows Subsystem for Linux)

```bash
# No terminal WSL
cp "/mnt/d/Ficando_rico/Projetos/private Key/key" ~/.ssh/oracle_key
chmod 600 ~/.ssh/oracle_key
ssh -i ~/.ssh/oracle_key ubuntu@134.65.248.235
```

---

## Comandos para Executar na VM

Uma vez conectado na VM, execute:

```bash
cd ~/pub-system

# 1. Verificar arquivos ZD2
ls -la scripts/deploy-blue-green.sh scripts/rollback-global.sh scripts/emergency-flags.sh scripts/zd2-validate.sh

# 2. Executar validação completa
bash scripts/zd2-validate.sh all

# Ou executar por fases:
bash scripts/zd2-validate.sh audit   # Auditoria inicial
bash scripts/zd2-validate.sh init    # Inicializar blue-green
bash scripts/zd2-validate.sh test    # Testar health/smoke
bash scripts/zd2-validate.sh deploy  # Simular deploy
bash scripts/zd2-validate.sh rollback # Simular rollback
bash scripts/zd2-validate.sh kill    # Testar kill switch
```

---

## Resultado Esperado

```
==========================================
  RESULTADO DA VALIDAÇÃO ZD2
════════════════════════════════════════════════════════════
  Tests Passaram:  XX
  Tests Falharam:   0
════════════════════════════════════════════════════════════

✓ TODOS OS TESTES PASSARAM

ZD2 está pronto para ativação:
  1. Descomente o job blue-green em .github/workflows/ci.yml
  2. Teste em staging primeiro
  3. Ative em produção
```

---

## Próximos Passos Após Validação

1. **Se validação passar:**
   - Editar `.github/workflows/ci.yml`
   - Descomentar job "Deploy Blue-Green (ZD2)"
   - Comentar job de deploy atual
   - Testar em staging

2. **Se validação falhar:**
   - Corrigir problemas identificados
   - Re-executar validação
   - Documentar ajustes

---

## Documentação Completa

- Relatório de Auditoria: `docs/sessions/2026-05-28/ZD2-VALIDACAO-RELATORIO.md`
- Guia de Validação: `docs/operations/ZD2-VALIDACAO-GUIA.md`
- Script de Validação: `scripts/zd2-validate.sh`
- Script de Inicialização: `scripts/init-blue-green.sh`

---

**Status:** Aguardando execução na VM para finalizar validação ZD2
