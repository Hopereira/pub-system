# Contrato — Estatísticas de Garçom

Endpoint: `GET /analytics/garcons/:id/estatisticas`.

## Identificadores e autorização

- `ADMIN` e `GERENTE` podem consultar um identificador no escopo administrativo
  permitido pelo guard e pelo tenant da requisição.
- `GARCOM` só pode consultar o próprio identificador; outro ID retorna `403`.
- Requisição sem autenticação válida retorna `401`.
- Um garçom existente sem entregas, um ID inexistente e um ID de outro tenant
  retornam `200` com métricas zeradas nas consultas administrativas permitidas.
  O endpoint não faz busca prévia de `Funcionario`; isso evita distinguir por
  status ou payload a existência de identificadores fora do tenant.

## Períodos e filtro temporal

O serviço captura um único instante `agora` por requisição e aplica o intervalo
inclusivo `dataInicio <= entregueEm <= agora` em consulta tenant-aware.

- `hoje`: do início do dia na semântica atualmente usada pelo processo até
  `agora`.
- `semana`: janela móvel de sete dias até `agora`.
- `mes`: janela móvel de trinta dias até `agora`.
- O limite inicial e o limite final são inclusivos.
- Entregas posteriores a `agora` não entram em totais, pontos, breakdown ou
  evolução diária.

## Timezone

Regra de negócio aprovada: `hoje` deve representar o dia civil do
estabelecimento.

Comportamento atualmente implementado: o início de `hoje` usa o timezone do
processo Node. O backend também possui helpers com `America/Sao_Paulo` como
timezone padrão para outros relatórios, mas este endpoint ainda não recebe
timezone por tenant.

Dependência contratual pendente: `Tenant` não possui fonte persistida e
confiável de timezone, e `itens_pedido.entregueEm` é `timestamp` sem timezone.
Sem uma decisão de schema/migração e de interpretação de dados históricos, não
é seguro inferir ou aplicar um fuso por estabelecimento. Esta regra de negócio
ainda não está implementada neste endpoint.
