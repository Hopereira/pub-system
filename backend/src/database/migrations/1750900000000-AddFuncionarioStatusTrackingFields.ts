import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * I2: Hotfix - Adiciona campos de tracking de login e status ao funcionario
 * Campos: terminal_online, ultimo_login_at, ultimo_terminal
 * Enum: PENDENTE, FERIAS
 * 
 * URGENTE: Esta migration corrige erro 500 no login causado por campos
 * ausentes no banco após deploy da Fase I2.
 */
export class AddFuncionarioStatusTrackingFields1750900000000 implements MigrationInterface {
  name = 'AddFuncionarioStatusTrackingFields1750900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Adicionar valores ao enum funcionario_status_enum se não existirem
    // PostgreSQL não suporta IF NOT EXISTS em ALTER TYPE ADD VALUE
    // Então verificamos primeiro
    // Detecta o nome real do enum (singular ou plural, dependendo de como o schema foi criado)
    const enumNameRows = await queryRunner.query(`
      SELECT typname FROM pg_type
      WHERE typname IN ('funcionario_status_enum', 'funcionarios_status_enum')
        AND typtype = 'e'
      LIMIT 1
    `);

    const enumName: string | null = enumNameRows[0]?.typname ?? null;

    if (enumName) {
      const enumValues = await queryRunner.query(`
        SELECT e.enumlabel FROM pg_type t
        JOIN pg_enum e ON t.oid = e.enumtypid
        WHERE t.typname = '${enumName}'
      `);
      const existingValues = enumValues.map((v: any) => v.enumlabel);

      if (!existingValues.includes('PENDENTE')) {
        await queryRunner.query(`ALTER TYPE ${enumName} ADD VALUE IF NOT EXISTS 'PENDENTE'`);
      }
      if (!existingValues.includes('FERIAS')) {
        await queryRunner.query(`ALTER TYPE ${enumName} ADD VALUE IF NOT EXISTS 'FERIAS'`);
      }
    }

    // Verificar se colunas existem antes de adicionar
    const columns = await queryRunner.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'funcionarios'
    `);

    const existingColumns = columns.map((c: any) => c.column_name);

    // Adicionar terminal_online se não existir
    if (!existingColumns.includes('terminal_online')) {
      await queryRunner.query(`
        ALTER TABLE funcionarios
        ADD COLUMN terminal_online boolean NOT NULL DEFAULT false
      `);
    }

    // Adicionar ultimo_login_at se não existir
    if (!existingColumns.includes('ultimo_login_at')) {
      await queryRunner.query(`
        ALTER TABLE funcionarios
        ADD COLUMN ultimo_login_at timestamp NULL
      `);
    }

    // Adicionar ultimo_terminal se não existir
    if (!existingColumns.includes('ultimo_terminal')) {
      await queryRunner.query(`
        ALTER TABLE funcionarios
        ADD COLUMN ultimo_terminal varchar(50) NULL
      `);
    }

    console.log('✅ Migration I2 aplicada: campos de tracking adicionados ao funcionario');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remover colunas (só se existirem)
    await queryRunner.query(`
      ALTER TABLE funcionarios
      DROP COLUMN IF EXISTS terminal_online,
      DROP COLUMN IF EXISTS ultimo_login_at,
      DROP COLUMN IF EXISTS ultimo_terminal
    `);

    // Nota: Não removemos valores do enum pois podem estar em uso
    console.log('⚠️ Down migration: colunas removidas (enum valores mantidos)');
  }
}
