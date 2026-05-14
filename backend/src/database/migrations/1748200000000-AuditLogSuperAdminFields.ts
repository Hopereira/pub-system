import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: AuditLogSuperAdminFields
 *
 * Adiciona campos reason e actor_id à tabela audit_logs (usados pelo Super Admin).
 * Também expande o enum audit_action com as novas ações de Super Admin.
 * Idempotente: usa IF NOT EXISTS e DO $$ para verificar valores de enum antes de inserir.
 */
export class AuditLogSuperAdminFields1748200000000 implements MigrationInterface {
  name = 'AuditLogSuperAdminFields1748200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Adicionar coluna reason (idempotente)
    await queryRunner.query(`
      ALTER TABLE audit_logs
      ADD COLUMN IF NOT EXISTS reason TEXT NULL
    `);

    // 2. Adicionar coluna actor_id (idempotente)
    await queryRunner.query(`
      ALTER TABLE audit_logs
      ADD COLUMN IF NOT EXISTS actor_id VARCHAR(255) NULL
    `);

    // 3. Adicionar novos valores ao enum audit_action_enum (idempotente via DO $$)
    const newValues = [
      'TENANT_SUSPENDED',
      'TENANT_REACTIVATED',
      'TENANT_PLAN_CHANGED',
      'TENANT_SOFT_DELETED',
      'TENANT_HARD_DELETE_REQUESTED',
      'TENANT_HARD_DELETED',
      'TENANT_UPDATED',
      'EMPRESA_UPDATED',
      'ADMIN_PASSWORD_RESET',
      'PASSWORD_LINK_GENERATED',
      'WELCOME_EMAIL_RESENT',
      'PAYMENT_GATEWAY_UPDATED',
    ];

    for (const value of newValues) {
      await queryRunner.query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_enum
            WHERE enumlabel = '${value}'
              AND enumtypid = (SELECT oid FROM pg_type WHERE typname = 'audit_logs_action_enum')
          ) THEN
            ALTER TYPE audit_logs_action_enum ADD VALUE '${value}';
          END IF;
        END
        $$
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remover colunas adicionadas
    await queryRunner.query(`ALTER TABLE audit_logs DROP COLUMN IF EXISTS reason`);
    await queryRunner.query(`ALTER TABLE audit_logs DROP COLUMN IF EXISTS actor_id`);
    // Nota: PostgreSQL não suporta remoção de valores de enum nativamente.
    // Para rollback completo do enum, seria necessário recriar o tipo.
  }
}
