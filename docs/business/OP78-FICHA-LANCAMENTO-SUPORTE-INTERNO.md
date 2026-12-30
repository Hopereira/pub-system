# PubSystem — ficha interna de lançamento e suporte

**Uso:** equipe de produto, onboarding e suporte. Não publicar como página comercial sem revisão do rollout.
**Base:** main `5189064d` (2026-12-30). Atualizar os estados de rollout antes de usar esta ficha com clientes.

## Oferta por plano

Os benefícios operacionais comuns já disponíveis no produto incluem pedidos, comandas, mesas, produtos, funcionários, cardápio digital, turnos e avaliações. Os recursos adicionais são controlados pela política de features persistida em `plans` e administrada pelo SUPER_ADMIN. Consultar o plano efetivo do tenant antes de prometer uma feature.

| Recurso de backup | FREE | BASIC | PRO | ENTERPRISE |
|---|---:|---:|---:|---:|
| Proteção global | Sim | Sim | Sim | Sim |
| Backup individual | Não | A cada 15 dias | Semanal | Diário |
| Retenção individual | — | 30 dias | 30 dias | 30 dias |
| Armazenamento inicial individual | — | 1 GB | 2 GB | 5 GB |
| Recovery points individuais | — | 2 | 5 | 30 |
| Exportação JSON | Não | Não | Sim | Sim |
| Solicitação de restore | Não | Sim | Sim | Sim |

Planos personalizados continuam configuráveis pelo SUPER_ADMIN. Não alterar nem arredondar os valores desta tabela em materiais de venda. Quotas e permissão de exportação devem seguir a configuração efetiva do plano; não pressupor que um nome de plano substitui a configuração persistida.

## Onboarding do novo tenant

1. O interessado começa pelo cadastro público e informa responsável, estabelecimento, contato e interesse de plano.
2. O provisionamento cria o tenant e a estrutura inicial em uma transação. O aceite de termos e privacidade é registrado pelo fluxo de cadastro.
3. O e-mail de primeiro acesso leva à definição de senha; o cliente define a senha e entra pelo login normal.
4. O SUPER_ADMIN acompanha o lead, confirma contato e plano, e ajuda com o primeiro acesso se o e-mail de ativação falhar.
5. O cliente confirma nome e dados do estabelecimento, organiza produtos/mesas/ambientes e inicia a operação.

Se o e-mail não chegar, conferir estado e endereço do lead/tenant, solicitar novo envio pelo detalhe do tenant e orientar o cliente a verificar spam. Nunca pedir que o cliente envie senha ou token de ativação ao suporte.

Referências: [`commercial-leads-onboarding.md`](./commercial-leads-onboarding.md), [`onboarding-v2-flow.md`](../onboarding/onboarding-v2-flow.md) e [`tenant-onboarding-refactor.md`](../onboarding/tenant-onboarding-refactor.md).

## O que dizer sobre backup e restore agora

### Disponibilidade implementada no código

- A proteção global existente usa o módulo de backup e o caminho/volume operacional documentado; o painel SUPER_ADMIN já contempla criação manual, scan, validação e preview de retenção para esse fluxo.
- Existe código para políticas de backup individual, agendamento, recovery points, retenção e solicitação de restore, além de armazenamento GCS de mídia. A existência do código ou de testes sintéticos não prova que o recurso individual esteja habilitado e operacional para clientes na implantação atual.
- A integração de fencing/restore seletivo está na PR #729, ainda pendente no snapshot desta ficha. O módulo de runtime de tenant recovery permanece opt-in. Não anunciar restore individual como disponível até a candidata ser integrada, ativada pelo rollout autorizado e validada no runtime pretendido.
- O serviço GCS de mídia não é, por si só, evidência de um bucket privado de backup separado, CMEK efetivo, identidade de runtime autorizada ou retenção offsite. Não expor URL pública para artefatos de recuperação.

### Frase segura para atendimento

> “O PubSystem mantém proteção global do sistema. A disponibilidade de backup e recuperação individual depende do plano e da ativação do recurso no ambiente. Vamos confirmar a configuração do seu tenant antes de informar frequência, exportação ou prazo de recuperação.”

Não prometa RPO, RTO, restauração self-service, recuperação de imagens/anexos ou cobertura de objetos externos sem evidência específica do ambiente e do artefato correlacionado.

## Roteiro de suporte

1. Identificar o tenant e o plano/configuração efetiva no SUPER_ADMIN; confirmar contato e escopo do pedido.
2. Para falha de onboarding/login, verificar o estado do tenant e do primeiro acesso; reenviar o onboarding pelo mecanismo existente. Não coletar senha, JWT ou token.
3. Para falha de backup, conferir último estado persistido, horário, tamanho/quota, recovery points e erro registrado. Preservar o último backup válido; não marcar falha como sucesso.
4. Para pedido de restore, abrir/acompanhar a solicitação persistida e confirmar autorização do SUPER_ADMIN, tenant, recovery point, motivo e compatibilidade. Até o runtime estar liberado, registrar como indisponível/aguardando rollout, sem tentar restaurar manualmente.
5. Registrar no ticket os fatos operacionais mínimos, estado e próxima ação. Manter comentário interno como interno; não anexar credenciais, dumps ou conteúdo de backup.
6. Escalar incidentes de integridade, isolamento ou perda de dados para engenharia. Não executar restore produtivo nem exclusões como tentativa de diagnóstico.

O suporte existente oferece tickets, categorias, estados, comentários internos e contexto de tela limitado. SLA prioritário é uma indicação visual por plano e não deve ser comunicado como prazo contratual sem regra operacional vigente. Veja [`support-center.md`](../super-admin/support-center.md) e [`support-attachments.md`](../operations/support-attachments.md).

## Checklist antes de iniciar vendas

- [ ] Confirmar catálogo e features efetivas dos planos em `/super-admin/planos/gestao`.
- [ ] Validar cadastro público, provisionamento, e-mail de primeiro acesso, definição de senha e login no ambiente liberado para onboarding.
- [ ] Confirmar suporte e responsável operacional; divulgar canais e horários aprovados.
- [ ] Se vender backup individual como incluído, confirmar agendamento ativo, quota, retenção, histórico persistido e restore habilitado para a implantação e plano do tenant.
- [ ] Confirmar separação/proteção do armazenamento privado, identidade de runtime, integridade e política de retenção no ambiente autorizado.
- [ ] Para atualização, completar o gate pré-update com backup correlacionado de banco e objetos, cópia protegida, migrations e rollback; deploy continua sujeito à autorização específica.
- [ ] Usar apenas alegações comerciais sustentadas pelo ambiente liberado; atualizar esta ficha quando gates reais mudarem.

## Gates atuais desta ficha

| Capacidade | Estado na base desta ficha | Condição para mudar a mensagem comercial |
|---|---|---|
| Onboarding/cadastro e primeiro acesso | Fluxo existente no código e documentação | Confirmar funcionamento no ambiente de rollout; não repetir homologação geral |
| Backup global | Mecanismo e runbook existentes; CI sintético não certifica objetos/runtime | Evidência do ambiente autorizado, artefatos correlacionados e operação preparada |
| Backup individual por plano | Política/código presentes; disponibilidade depende da ativação runtime | Scheduler, quota/retention e persistência confirmados na implantação candidata |
| Restore individual | Executor/requests/fencing em integração; #729 pendente nesta base | PR/checks, runtime opt-in ativado em rollout autorizado e PG17/isolamento aprovados |
| GCS privado/CMEK/identidade | Código de storage existente; configuração real de backup não confirmada por esta ficha | Verificar recurso e identidade em acesso autorizado, sem usar dados ou links públicos |

O gate pré-atualização e rollback está em [`OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md`](../infra/OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md); o runbook global fica em [`backup-e-restore.md`](../infra/backup-e-restore.md). Esses documentos não autorizam deploy, restore produtivo ou mudança destrutiva.
