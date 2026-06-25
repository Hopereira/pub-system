# RELATÓRIO SPRINT 3.6 — ADR-0001: Estado Atual + Histórico Operacional

**Data:** 2026-06-25  
**Sprint:** 3.6  
**Tipo:** Documentação arquitetural — zero alteração de produção  
**Objetivo:** Formalizar a decisão arquitetural das Sprints 3.5 e anteriores como ADR oficial.

---

## 1. Resumo Executivo

A Sprint 3.6 criou a ADR-0001 (`docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md`) e atualizou a documentação de domínio e negócio para torná-la a referência obrigatória de arquitetura.

Nenhum código de produção foi alterado. Nenhuma migration foi criada. Nenhum teste foi modificado.

---

## 2. Documentos Criados

| Arquivo | Tipo | Descrição |
|---|---|---|
| `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md` | ADR | Decisão oficial: Estado Atual (`ItemPedido`) + Histórico Operacional (`ItemPedidoHistorico`) quando necessário; rejeição de Event Sourcing completo e da continuidade do modelo de colunas achatadas |
| `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_6_ADR_ESTADO_ATUAL_HISTORICO.md` | Relatório de sessão | Este documento |

---

## 3. Documentos Alterados

| Arquivo | Alteração | Linha aproximada |
|---|---|---|
| `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` | Adicionada seção **12. Decisões Arquiteturais** com referência a ADR-0001; renumeração da seção **13. Gaps e Riscos** para **14** | 290–296 |
| `docs/current/REGRAS_NEGOCIO.md` | Adicionada observação arquitetural na seção **2. Pedido e Itens**, referenciando ADR-0001 e o modelo de histórico operacional | 39 |

---

## 4. Leitura Obrigatória Validada

Para garantir consistência, todos os documentos abaixo foram considerados antes e durante a criação da ADR:

- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md` — entidades, state machine, endpoints, WebSocket, módulos e E2E
- `docs/current/REGRAS_NEGOCIO.md` — regras do domínio de pedidos e itens
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_0_AUDITORIA_SISTEMICA_DOMINIO.md` — estado do sistema pós Sprint 3.0
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_5_ARQUITETURA_HISTORICO_EVENTOS.md` — análise de histórico que originou a ADR

---

## 5. ADR-0001 — Pontos Principais

### Decisão

- **Estado atual:** `ItemPedido` continua sendo a fonte de verdade.
- **Histórico:** Quando uma funcionalidade concreta exigir, será criada a tabela `ItemPedidoHistorico` (append-only).
- **Event Sourcing:** Rejeitado. Não se reconstruirá estado atual a partir de eventos.
- **Colunas achatadas:** Rejeitado. Não se adicionarão mais campos `{id + timestamp}` em `ItemPedido` para registrar novos eventos operacionais.

### Alternativas rejeitadas

- **Event Sourcing completo:** custo de migração desproporcional, complexidade de consistência e modelo mental excessivo para o problema.
- **Continuar adicionando colunas:** gera crescimento indefinido de `ItemPedido`, não registra transições e eventos bloqueados, e dificulta analytics sobre períodos fechados.

### Critérios para implementação

A tabela `ItemPedidoHistorico` só poderá ser criada quando houver uma funcionalidade concreta, como:

- timeline do cliente via QR
- replay operacional de comanda
- ranking histórico com tendência
- medalhas por temporada
- IA / previsão de demanda
- auditoria LGPD obrigatória

### Fonte da verdade

```
Estado Atual   → ItemPedido
Histórico      → ItemPedidoHistorico (quando criado)
Analytics hoje → ItemPedido
Analytics futuro → migrar gradualmente para ItemPedidoHistorico quando houver benefício real
```

---

## 6. Validação de Consistência

| Item | Verificado | Prova |
|---|---|---|
| Nomenclatura ADR-0001 | ✅ | Nome de arquivo segue padrão existente em `docs/architecture/adr/` |
| Status "Accepted" | ✅ | ADR e `MAPA_DOMINIO` consistentes |
| Referência cruzada MAPA_DOMINIO ↔ ADR | ✅ | MAPA_DOMINIO seção 12 aponta para ADR-0001; ADR-0001 referencia MAPA_DOMINIO |
| Referência cruzada REGRAS_NEGOCIO ↔ ADR | ✅ | Bloco observacional cita ADR-0001 explicitamente |
| ADR cita relatórios 3.0 e 3.5 | ✅ | Seção "Referências" da ADR lista ambos |
| Nenhuma regra de negócio alterada | ✅ | Apenas observação arquitetural adicionada em `REGRAS_NEGOCIO.md` |
| Nenhuma migration | ✅ | Apenas `.md` criados/alterados |
| Nenhum código alterado | ✅ | Apenas documentação |
| Nenhum teste alterado | ✅ | Apenas documentação |

---

## 7. Arquitetura Documentada

O resultado desta sprint é a introdução de uma **barreira arquitetural intencional**: antes de qualquer pessoa adicionar um novo estado em `ItemPedido`, um novo par de colunas de rastreabilidade, ou propor Event Sourcing, a ADR-0001 deve ser consultada.

Isso protege o domínio operacional de duas armadilhas:
1. **Crescimento indefinido de `ItemPedido`** como entidade de rastreabilidade.
2. **Adoção de Event Sourcing completo** sem necessidade real e com custo desproporcional.

---

## 8. Critério de Sucesso

A sprint está concluída quando:

- [x] ADR-0001 criada em `docs/architecture/adr/`
- [x] Arquitetura oficial documentada com status Accepted
- [x] `MAPA_DOMINIO_PUBSYSTEM.md` atualizado com seção "Decisões Arquiteturais"
- [x] `REGRAS_NEGOCIO.md` atualizado com observação sobre histórico operacional
- [x] Documentação consistente e referências cruzadas verificadas
- [x] **Zero linhas de produção alteradas**
- [x] **Zero testes alterados**
- [x] **Zero migrations criadas**
- [x] Relatório de sessão gerado

---

## 9. Próximos Passos

- Sprint 4.x: decidir qual funcionalidade concreta justificará a criação de `ItemPedidoHistorico`.
- Quando a funcionalidade for escolhida, criar uma ADR de implementação referenciando ADR-0001.
- Manter ADR-0001 como referência obrigatória em revisões de código do domínio de pedidos.

---

## 10. Arquivos Afetados (Resumo)

**Criados:**
- `docs/architecture/adr/ADR-0001-estado-atual-historico-operacional.md`
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_6_ADR_ESTADO_ATUAL_HISTORICO.md`

**Alterados:**
- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md`
- `docs/current/REGRAS_NEGOCIO.md`

**Não alterados:**
- Código-fonte (backend/frontend/tests)
- Migrations
- DTOs / Entidades
- Comportamento do sistema
