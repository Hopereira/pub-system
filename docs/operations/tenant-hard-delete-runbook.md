# Runbook  Hard Delete de Tenant

## 1. Objetivo

Orientar uma operação permanente e controlada de hard delete de tenant, executada exclusivamente por operador autenticado como Super Admin, usando os controles oficiais do painel e do backend.

## 2. Escopo

Use este runbook quando houver uma solicitação operacional aprovada para remoção permanente de tenant, quando o backend indicar falha específica de hard delete, ou quando for necessário investigar erro 409, erro 500, falha de storage cleanup ou problema de autorização temporária nesse fluxo.

Não use este runbook para soft delete, suspensão, correção de cadastro, rollback de deploy, limpeza manual de banco, restauração de backup ou investigação genérica de tenant sem relação com hard delete.

## 3. Risco e impacto

O hard delete remove permanentemente o tenant e dados associados.

Após DELETE 200, não existe rollback transacional simples.

Recuperação depende de backup e procedimento separado.

Storage removido pode exigir recuperação externa.

## 4. Responsáveis

- Operador SUPER_ADMIN: conduz a operação no painel e registra evidências.
- Responsável técnico de plantão: valida blockers, falhas e risco operacional.
- Responsável por backup/restore, quando necessário: confirma backup, restore test e viabilidade de recuperação.

## 5. Pré-condições

- [ ] Tenant correto confirmado por ID, slug e nome.
- [ ] Status do tenant elegível conforme backend.
- [ ] `scheduledDeletionAt` definido e vencido.
- [ ] Assinatura ativa ausente.
- [ ] Deletion report revisado.
- [ ] Storage report revisado.
- [ ] `blockedUnsafeObjects` vazio.
- [ ] Backup avaliado.
- [ ] Restore test avaliado.
- [ ] Kill switch inativo.
- [ ] Health OK.
- [ ] Readiness OK.
- [ ] Autorização temporária válida.
- [ ] Motivo operacional registrado.

## 6. Stop conditions

Pare a operação quando:

- o tenant não corresponde ao solicitado;
- existe qualquer blocker retornado pelo backend;
- o backup é insuficiente;
- o restore test falhou ou não é confiável;
- o storage report indica storage inseguro;
- existe constraint inesperada;
- health ou readiness estão degradados;
- a autorização está expirada, revogada ou já usada;
- há dúvida operacional sobre impacto, recuperação ou identidade do tenant.

## 7. Autorização temporária

A autorização temporária expira, é de uso único e pode ser revogada antes da execução.

Não crie autorização antecipadamente sem intenção imediata de executar. Não reutilize autorização consumida. Se a autorização expirar, for revogada ou já tiver sido usada, reavalie eligibility e crie uma nova autorização somente após nova aprovação operacional.

## 8. Execução

Execute somente pelo painel Super Admin.

Antes de confirmar:

- preencha o motivo;
- confira o slug exato;
- digite `EXCLUIR DEFINITIVAMENTE`;
- aguarde o countdown e confirme que a autorização continua válida;
- clique uma única vez.

Não use `curl`, SQL, shell, script ou acesso direto ao banco para executar hard delete.

## 9. Tratamento de falhas

### HTTP 409

Pare. Não repita.

Registre `errorCode`, tabela, constraint e `detail` sanitizado. Investigue a ordem de deleção ou a FK bloqueante. Abra hotfix isolado se a dependência precisar ser adicionada ao deletion report ou à ordem de cleanup.

### HTTP 500

Pare. Não repita manualmente de forma cega.

Colete client error, incidente, audit log e logs do backend. Confirme se houve transação parcial e preserve a evidência antes de qualquer nova tentativa.

### Storage cleanup

Pare. Não avance para deleção do banco.

Preserve o storage report. Investigue objetos inseguros, permissões, indisponibilidade do provider ou falha de cleanup antes de nova autorização.

### Autorização expirada, revogada ou usada

Não reutilize.

Reavalie eligibility. Crie nova autorização apenas após nova aprovação operacional e com intenção imediata de execução.

## 10. Pós-validação

- [ ] Tenant ausente da listagem.
- [ ] Outros tenants acessíveis.
- [ ] Auditoria Global contém evento e snapshots.
- [ ] Health OK.
- [ ] Readiness OK.
- [ ] Sem novos incidentes relacionados.
- [ ] Sem novos client errors relacionados.
- [ ] Storage esperado após cleanup.

## 11. Evidências

Registre:

- `tenantId`;
- `tenantSlug`;
- `tenantName`;
- `authorizationId`;
- motivo;
- deletion report;
- storage report;
- backup status;
- restore test;
- audit IDs;
- deploy commit;
- cor ativa;
- health/readiness;
- incidentes posteriores;
- client errors posteriores.

Não armazene secrets, tokens, cookies, credenciais, payload sensível ou dados pessoais desnecessários.

## 12. Recuperação

Antes do DELETE 200, cancele a operação ou revogue a autorização.

Depois do DELETE 200, recuperação é somente por processo separado e backup. Rollback de deploy não restaura tenant deletado.

## 13. Encerramento

Encerre a operação somente quando:

- evidências foram preservadas;
- auditoria foi confirmada;
- plataforma está saudável;
- incidentes relacionados foram tratados;
- não há recorrência;
- não há dúvida sobre o estado final do tenant.

## 14. Histórico conhecido

O fluxo de hard delete já foi endurecido após eventos históricos:

- retry automático em DELETE foi removido;
- erro SQL passou a ser diagnosticável de forma controlada;
- dependência de retirada de itens foi corrigida;
- auditoria global futura passou a sobreviver por snapshots sem FK relacional de tenant.
