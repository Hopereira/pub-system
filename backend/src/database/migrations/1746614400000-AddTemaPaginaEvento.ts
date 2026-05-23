import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTemaPaginaEvento1746614400000 implements MigrationInterface {
  name = 'AddTemaPaginaEvento1746614400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "paginas_evento" ADD COLUMN IF NOT EXISTS "cor_primaria" varchar(7) DEFAULT '#7c3aed'`);
    await queryRunner.query(`ALTER TABLE "paginas_evento" ADD COLUMN IF NOT EXISTS "fonte" varchar(50) DEFAULT 'Inter'`);
    await queryRunner.query(`ALTER TABLE "paginas_evento" ADD COLUMN IF NOT EXISTS "tamanho_fonte" integer DEFAULT 24`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove as colunas na ordem inversa
    await queryRunner.dropColumn('paginas_evento', 'tamanho_fonte');
    await queryRunner.dropColumn('paginas_evento', 'fonte');
    await queryRunner.dropColumn('paginas_evento', 'cor_primaria');
  }
}
