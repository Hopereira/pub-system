import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration: TenantLifecycleFields
 *
 * Adiciona campos de ciclo de vida na tabela `tenants`:
 * - lifecycle_type ENUM('NORMAL','DEMO_INTERNAL') DEFAULT 'NORMAL'
 * - trial_ends_at TIMESTAMP NULLABLE
 * - suspended_at TIMESTAMP NULLABLE
 * - suspension_reason VARCHAR(500) NULLABLE
 * - deletion_notice_sent_at TIMESTAMP NULLABLE
 * - scheduled_deletion_at TIMESTAMP NULLABLE
 * - deleted_at TIMESTAMP NULLABLE
 * - billing_enabled BOOLEAN DEFAULT true
 * - auto_suspend_enabled BOOLEAN DEFAULT true
 * - auto_delete_enabled BOOLEAN DEFAULT false
 *
 * Backfill seguro:
 * - tenant slug='pub-demo' → lifecycle_type = 'DEMO_INTERNAL'
 * - tenants com status='TRIAL' → trial_ends_at = created_at + 14 dias
 *
 * TODAS as colunas são nullable ou têm DEFAULT seguro.
 * Nenhuma coluna é NOT NULL sem valor padrão.
 * Nenhum dado existente é alterado de forma destrutiva.
 */
export class TenantLifecycleFields1748400000000 implements MigrationInterface {
  name = 'TenantLifecycleFields1748400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Criar o tipo ENUM para lifecycle_type
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE tenant_lifecycle_type_enum AS ENUM ('NORMAL', 'DEMO_INTERNAL');
      EXCEPTION
        WHEN duplicate_object THEN null;
      END $$;
    `);

    // 2. Adicionar coluna lifecycle_type com DEFAULT 'NORMAL'
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS lifecycle_type tenant_lifecycle_type_enum NOT NULL DEFAULT 'NORMAL';
    `);

    // 3. Adicionar trial_ends_at (nullable)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS trial_ends_at TIMESTAMP WITH TIME ZONE;
    `);

    // 4. Adicionar suspended_at (nullable — campo tipado, migra o que estava no config JSONB)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMP WITH TIME ZONE;
    `);

    // 5. Adicionar suspension_reason (nullable)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS suspension_reason VARCHAR(500);
    `);

    // 6. Adicionar deletion_notice_sent_at (nullable)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS deletion_notice_sent_at TIMESTAMP WITH TIME ZONE;
    `);

    // 7. Adicionar scheduled_deletion_at (nullable)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS scheduled_deletion_at TIMESTAMP WITH TIME ZONE;
    `);

    // 8. Adicionar deleted_at (nullable — para anonimização futura)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;
    `);

    // 9. billing_enabled DEFAULT true
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS billing_enabled BOOLEAN NOT NULL DEFAULT true;
    `);

    // 10. auto_suspend_enabled DEFAULT true
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS auto_suspend_enabled BOOLEAN NOT NULL DEFAULT true;
    `);

    // 11. auto_delete_enabled DEFAULT false (NUNCA ativa automaticamente)
    await queryRunner.query(`
      ALTER TABLE tenants
      ADD COLUMN IF NOT EXISTS auto_delete_enabled BOOLEAN NOT NULL DEFAULT false;
    `);

    // 12. Índice para queries de lifecycle (lifecycle_type + status)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_tenants_lifecycle_type ON tenants (lifecycle_type);
    `);

    // 13. Índice para scheduled_deletion_at (jobs futuros)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_tenants_scheduled_deletion_at ON tenants (scheduled_deletion_at)
      WHERE scheduled_deletion_at IS NOT NULL;
    `);

    // --- BACKFILL SEGURO ---

    // 14. Marcar pub-demo como DEMO_INTERNAL (só por slug — único backfill por slug permitido)
    await queryRunner.query(`
      UPDATE tenants
      SET
        lifecycle_type = 'DEMO_INTERNAL',
        billing_enabled = false,
        auto_suspend_enabled = false,
        auto_delete_enabled = false
      WHERE slug = 'pub-demo';
    `);

    // 15. Preencher trial_ends_at para todos os tenants com status TRIAL
    //     usando a regra atual: created_at + 14 dias
    await queryRunner.query(`
      UPDATE tenants
      SET trial_ends_at = created_at + INTERVAL '14 days'
      WHERE status = 'TRIAL' AND trial_ends_at IS NULL;
    `);

    // 16. Migrar suspendedAt do config JSONB para coluna tipada (se existir)
    await queryRunner.query(`
      UPDATE tenants
      SET
        suspended_at = (config->>'suspendedAt')::TIMESTAMP WITH TIME ZONE,
        suspension_reason = config->>'suspensionReason'
      WHERE
        status = 'SUSPENSO'
        AND config->>'suspendedAt' IS NOT NULL
        AND suspended_at IS NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_tenants_scheduled_deletion_at`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_tenants_lifecycle_type`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS auto_delete_enabled`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS auto_suspend_enabled`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS billing_enabled`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS deleted_at`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS scheduled_deletion_at`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS deletion_notice_sent_at`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS suspension_reason`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS suspended_at`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS trial_ends_at`);
    await queryRunner.query(`ALTER TABLE tenants DROP COLUMN IF EXISTS lifecycle_type`);
    await queryRunner.query(`DROP TYPE IF EXISTS tenant_lifecycle_type_enum`);
  }
}
