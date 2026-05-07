import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

export class AddTemaPaginaEvento1746614400000 implements MigrationInterface {
  name = 'AddTemaPaginaEvento1746614400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Adiciona coluna cor_primaria
    await queryRunner.addColumn(
      'paginas_evento',
      new TableColumn({
        name: 'cor_primaria',
        type: 'varchar',
        length: '7',
        isNullable: true,
        default: "'#7c3aed'",
      }),
    );

    // Adiciona coluna fonte
    await queryRunner.addColumn(
      'paginas_evento',
      new TableColumn({
        name: 'fonte',
        type: 'varchar',
        length: '50',
        isNullable: true,
        default: "'Inter'",
      }),
    );

    // Adiciona coluna tamanho_fonte
    await queryRunner.addColumn(
      'paginas_evento',
      new TableColumn({
        name: 'tamanho_fonte',
        type: 'integer',
        isNullable: true,
        default: '24',
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remove as colunas na ordem inversa
    await queryRunner.dropColumn('paginas_evento', 'tamanho_fonte');
    await queryRunner.dropColumn('paginas_evento', 'fonte');
    await queryRunner.dropColumn('paginas_evento', 'cor_primaria');
  }
}
