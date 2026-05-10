import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migration para adicionar valores faltantes ao enum funcionarios_cargo_enum
 * 
 * Valores originais: ADMIN, CAIXA, GARCOM, COZINHA
 * Valores a adicionar: SUPER_ADMIN, GERENTE, COZINHEIRO, BARTENDER
 * 
 * Esta migration ├® segura para produ├º├úo - apenas adiciona valores, n├úo remove.
 */
export class AddMissingCargoEnumValues1707660000000 implements MigrationInterface {
  name = 'AddMissingCargoEnumValues1707660000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Verificar se o enum existe
    const enumExists = await queryRunner.query(`
      SELECT 1 FROM pg_type WHERE typname = 'funcionarios_cargo_enum'
    `);

    if (enumExists.length === 0) {
      // Se o enum n├úo existe, criar com todos os valores
      await queryRunner.query(`
        CREATE TYPE "public"."funcionarios_cargo_enum" AS ENUM(
          'SUPER_ADMIN', 'ADMIN', 'GERENTE', 'CAIXA', 'GARCOM', 'COZINHEIRO', 'COZINHA', 'BARTENDER'
        )
      `);
      console.log('Ô£à Enum funcionarios_cargo_enum criado com todos os valores');
      return;
    }

    // Adicionar valores faltantes ao enum existente
    // PostgreSQL permite adicionar valores com ALTER TYPE ... ADD VALUE
    
    const valuesToAdd = ['SUPER_ADMIN', 'GERENTE', 'COZINHEIRO', 'BARTENDER'];
    
    for (const value of valuesToAdd) {
      try {
        // Verificar se o valor j├í existe
        const valueExists = await queryRunner.query(`
          SELECT 1 FROM pg_enum 
          WHERE enumtypid = (SELECT oid FROM pg_type WHERE typname = 'funcionarios_cargo_enum')
          AND enumlabel = $1
        `, [value]);

        if (valueExists.length === 0) {
          // Adicionar o valor ao enum
          // Nota: ADD VALUE n├úo pode ser executado dentro de uma transa├º├úo em algumas vers├Áes do PostgreSQL
          // Por isso usamos IF NOT EXISTS (PostgreSQL 9.3+)
          await queryRunner.query(`
            ALTER TYPE "public"."funcionarios_cargo_enum" ADD VALUE IF NOT EXISTS '${value}'
          `);
          console.log(`Ô£à Valor '${value}' adicionado ao enum funcionarios_cargo_enum`);
        } else {
          console.log(`Ôä╣´©Å Valor '${value}' j├í existe no enum funcionarios_cargo_enum`);
        }
      } catch (error) {
        // Se o valor j├í existe, ignora o erro
        if (error.message?.includes('already exists')) {
          console.log(`Ôä╣´©Å Valor '${value}' j├í existe no enum`);
        } else {
          throw error;
        }
      }
    }

    console.log('Ô£à Migration AddMissingCargoEnumValues conclu├¡da');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // ÔÜá´©Å ATEN├ç├âO: Remover valores de enum no PostgreSQL ├® complexo e pode quebrar dados existentes
    // Esta migration de rollback apenas documenta o que foi feito, n├úo reverte automaticamente
    
    console.log('ÔÜá´©Å AVISO: Rollback de valores de enum n├úo ├® recomendado.');
    console.log('Se necess├írio, fa├ºa manualmente:');
    console.log('1. Crie um novo enum sem os valores');
    console.log('2. Atualize a coluna para usar o novo enum');
    console.log('3. Remova o enum antigo');
    console.log('4. Renomeie o novo enum');
    
    // N├úo executamos nada automaticamente para evitar perda de dados
  }
}
