# Playbooks

Pasta reservada para playbooks especificos por modulo, fluxo operacional ou area de negocio do PubSystem.

Finalidade:

- Concentrar instrucoes especificas de dominios como Super Admin, auth, garcom, caixa, delivery e pedidos.
- Evitar que documentos de modulo fiquem misturados com governanca global.
- Servir como proxima camada depois dos documentos em `.agents/core/`.

Nao criar playbooks genericos aqui sem necessidade real. Cada playbook deve ter escopo claro, modulo definido e referencias para a documentacao oficial.

## Playbooks de certificacao disponiveis

Baseline:

- `certificacao/BASELINE_ORIGIN_MAIN.md`
- `certificacao/SMOKE_PERSONAS.md`

Infra:

- `infra/DOCKER_SNAP_PRODUCTION_CERTIFICATION.md`

Backup:

- `backup/RESTORE_DR_CERTIFICATION.md`

Seguranca:

- `security/TENANT_ISOLATION_CERTIFICATION.md`

Auth:

- `auth/MULTI_SESSION_REGRESSION.md`

Billing:

- `billing/BILLING_SANDBOX_CERTIFICATION.md`

Legal:

- `legal/LGPD_OPERATIONAL_CERTIFICATION.md`

Analytics:

- `analytics/ANALYTICS_TRUTH_CERTIFICATION.md`

Estes playbooks nao executam certificacoes por si so. Eles definem escopo, comandos permitidos/proibidos, evidencias e criterios para tarefas futuras autorizadas.
