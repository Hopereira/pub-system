# Destinatários oficiais de comunicações do tenant

## Objetivo e compatibilidade

Esta fundação define configurações explícitas de destinatário e uma observação somente leitura. Ela é aditiva: não cria registros para tenants existentes, não modifica Tenant, Funcionário, permissões, provisionamento, outbox, e-mails legados ou delivery.

## Auditoria resumida

`Tenant` não possui owner, contato financeiro, contato de segurança ou criador persistido. `Funcionario` suporta vários ADMINs e os fluxos legados usam `findOne` sem ordenação em `getTenantAdminContact`. Portanto, ADMIN inicial, primeiro ADMIN, menor ID e criador não são fontes canônicas.

O modelo novo usa apenas funcionários existentes. Não foi adicionado `external_email`: não há política de armazenamento/criptografia específica para esse PII no modelo atual.

## Modelo e cardinalidade de transição

`tenant_lifecycle_notification_recipients` contém `tenant_id`, `role`, `funcionario_id` e `is_active`.

| Papel | Cardinalidade ativa | Ausência durante adoção |
| --- | --- | --- |
| PRIMARY_OWNER | 0..1, protegida por índice único parcial | `PRIMARY_OWNER_NOT_DEFINED` / `NOT_CONFIGURED` |
| BILLING_CONTACT | 0..N | `BILLING_CONTACT_NOT_DEFINED` / `NOT_CONFIGURED` |
| SECURITY_CONTACT | 0..N | `SECURITY_CONTACT_NOT_DEFINED` / `NOT_CONFIGURED` |
| ALL_ACTIVE_ADMINS | Grupo dinâmico, sem linhas próprias | `NO_ACTIVE_ADMIN_RECIPIENTS` |

As FKs são `tenant_id ON DELETE CASCADE` e `funcionario_id ON DELETE CASCADE`. A tabela é configuração operacional, não auditoria histórica; snapshots futuros devem ocorrer antes de exclusões e permanecem fora desta PR.

## Resolver e privacidade

Não há fallback implícito. Papéis configurados exigem funcionário do tenant, ativo e com e-mail válido. `ALL_ACTIVE_ADMINS` filtra ADMINs ativos, normaliza (`trim` + lowercase), deduplica e ordena por e-mail normalizado.

O snapshot futuro contém somente política, origem, referência de funcionário e SHA-256 do e-mail normalizado. Preview e logs não retornam e-mail, nome, telefone, slug, tokens ou metadata.

## Adoção gradual

1. Schema e preview de observabilidade (esta PR).
2. Endpoints transacionais de configuração.
3. UI e governança.
4. Configuração progressiva dos tenants existentes.
5. Produtores da outbox por domínio.
6. Delivery atrás de flags.
7. Retirada controlada da resolução legada.

Enquanto os e-mails legados permanecerem, o preview expõe `legacyResolutionActive=true` e `migrationStatus=LEGACY_ONLY` para lacunas sem configuração. A atribuição automática do ADMIN inicial não existe nesta PR: `NEW_TENANT_OWNER_ASSIGNMENT_POLICY_NOT_IMPLEMENTED` é decisão futura.

O estado de prontidão é deliberadamente não bloqueante: `NOT_CONFIGURED`, `CONFIGURED_VALID` e `CONFIGURED_INVALID` descrevem a configuração nova; `LEGACY_ONLY` é exposto como estado de migração enquanto a resolução legada permanece ativa. `NOT_CONFIGURED` não altera autorização, provisionamento nem delivery.

## Provas

- Migration aditiva e zero backfill com tenant existente.
- Índice parcial rejeita dois PRIMARY_OWNER ativos concorrentes.
- Billing e security aceitam múltiplos registros.
- Revogar owner ativo permite configurar um novo owner; rollback não deixa linha parcial.
- Check de papel rejeita valores fora das três políticas configuráveis.
- Exclusão de tenant remove apenas a configuração operacional associada.
- Exclusão de funcionário remove somente sua configuração.
- Down/up remove e recria somente a tabela nova.
- Nenhum produtor da outbox, fila, e-mail ou delivery é integrado.

## Validações executadas

| Comando | Resultado |
| --- | --- |
| Specs unitários e regressões selecionadas | 8 suítes, 103 testes, exit 0 |
| Spec PostgreSQL dedicado | 1 suíte, 6 testes, exit 0 |
| Suíte PostgreSQL integral com schema histórico sincronizado | 5 suítes, 20 testes, exit 0 |
| `npm run tenant:unsafe-check` | exit 0 |
| `npm run lint` | exit 0; 167 warnings preexistentes, nenhum erro |
| `npx tsc --noEmit` | exit 0 |
| `npx nest build` | exit 0 |
| `git diff --check` | exit 0 |

A tentativa de popular um PostgreSQL vazio apenas por `migration:run` falhou antes desta feature, em migration histórica que consulta `tenants` antes de a tabela existir. Para a prova da fundação, o schema descartável foi sincronizado e a migration nova foi exercitada explicitamente pelo spec dedicado; nenhum banco persistente foi usado.
