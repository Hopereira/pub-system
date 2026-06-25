# ADR: BARTENDER como subtipo de preparo

**Data:** 2026-06-19  
**Status:** Aceito

---

## Contexto

O sistema possui dois tipos de ambientes operacionais:

- **PREPARO** — onde itens são preparados (cozinha, bar, confeitaria, etc.)
- **ATENDIMENTO** — onde clientes são atendidos (salão, varanda, balcão)

Historicamente, a separação de cargos de preparo era apenas `COZINHEIRO`. Com a expansão do sistema para estabelecimentos com bar próprio, surgiu o cargo `BARTENDER` para representar profissionais que preparam bebidas.

Há também o alias legado `COZINHA`, criado durante uma fase de refatoração anterior, que é tratado como sinônimo de `COZINHEIRO` no código.

---

## Decisão

**`BARTENDER` usa o mesmo fluxo operacional de preparo do `COZINHEIRO`, diferenciado apenas por ambiente, fila e tipo de produto.**

Não existe um fluxo separado proprietário para `BARTENDER`. A distinção ocorre em:

1. **Ambiente** — `BARTENDER` opera em um ambiente de preparo do tipo "Bar" ou equivalente, configurado pelo `ADMIN`.
2. **Fila de pedidos** — pedidos com itens vinculados ao ambiente do bar são direcionados para o painel do `BARTENDER`.
3. **Produto** — produtos de bebida são vinculados ao ambiente de preparo do bar.

---

## Diferença entre `COZINHEIRO`, `COZINHA` e `BARTENDER`

| Cargo | Status | Descrição |
|---|---|---|
| `COZINHEIRO` | ✅ Canônico | Cargo oficial para preparo de alimentos |
| `COZINHA` | ⚠️ Alias legado | Sinônimo de `COZINHEIRO` — mantido por compatibilidade com dados existentes no banco |
| `BARTENDER` | ✅ Ativo | Cargo para preparo de bebidas/bar — mesmo fluxo operacional, ambiente diferente |

### Sobre `COZINHA` (alias legado)

- Existe no enum `Cargo` e em alguns `@Roles()` decorators como `Cargo.COZINHA`.
- **Não deve ser removido** enquanto houver dados de funcionários com `cargo = 'COZINHA'` no banco.
- Novos funcionários de preparo devem ser criados com `cargo: COZINHEIRO`.
- `COZINHA` não aparece na interface do usuário como opção de cargo novo — é tratado como legado transparentemente.

---

## Fluxo operacional compartilhado

Ambos `COZINHEIRO` e `BARTENDER` seguem o mesmo ciclo:

```
1. Receber notificação via WebSocket (novo_pedido_ambiente:{ambienteId})
2. Abrir painel de preparo (/dashboard/operacional/:ambienteId)
3. Ver pedidos na fila (status: FEITO)
4. Mover item para EM_PREPARO
5. Marcar item como PRONTO
6. Garçom retira o item (RETIRADO)
7. Item entregue ao cliente (ENTREGUE)
```

A diferença é apenas qual `ambienteId` cada cargo monitora.

---

## Restrições de `BARTENDER`

Idênticas às de `COZINHEIRO`:

- Não cria pedidos nem comandas.
- Não fecha comanda.
- Não acessa clientes, caixa, relatórios financeiros ou módulos administrativos.
- Não cria, edita nem deleta produtos, mesas ou ambientes.
- Não gerencia funcionários, cargos ou configurações da empresa.

---

## Consequências

**Positivas:**
- Sem duplicação de código — `BARTENDER` reutiliza toda a infraestrutura de preparo.
- Configuração dinâmica — o `ADMIN` cria o ambiente "Bar" e vincula produtos a ele.
- Extensível — novos subtipos de preparo (ex: `CONFEITEIRO`) poderiam seguir o mesmo padrão.

**A atentar:**
- `BARTENDER` deve estar incluído nos `@Roles()` de todas as rotas operacionais de preparo onde `COZINHEIRO` está presente.
- Se uma rota de preparo listar apenas `COZINHEIRO` mas não `BARTENDER`, é provável que seja um bug de omissão.

---

## Cobertura E2E

- `BARTENDER` ainda **não tem** cobertura E2E Playwright dedicada.
- Cobertura unitária: `BARTENDER` está incluído no enum `Cargo` e em `ROLES_OPERACIONAIS`.
- Próximo passo sugerido: adicionar `BARTENDER` ao seed E2E (`backend/scripts/seed-e2e.ts`) e criar spec em `frontend/e2e/specs/operacional.spec.ts`.

---

## Referências

- `backend/src/modulos/funcionario/enums/cargo.enum.ts`
- `backend/src/modulos/pedido/pedidos.gateway.ts`
- `docs/current/PERMISSOES.md`
- `docs/personas/personas-e-casos-de-uso.md` — seções 2.6 (Cozinheiro) e 2.7 (Bartender)
