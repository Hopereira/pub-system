import dataSource from './database/data-source';
import { runMigrationsSafely } from './database/bootstrap';
import {
  assertRuntimePrivilegeBootstrapMarker,
  runMigrationsWithRuntimeHistoryRestriction,
} from './database/runtime-role-privileges';

async function runMigrations() {
  try {
    const runtimePrivilegeApply = process.env.DB_RUNTIME_PRIVILEGES_APPLY === 'true';
    const migrationUser = process.env.DB_MIGRATION_USER;
    const runtimeUser = process.env.DB_RUNTIME_USER?.trim();
    const splitRolesRequired = process.env.NODE_ENV === 'production'
      || Boolean(migrationUser)
      || Boolean(runtimeUser);
    if (splitRolesRequired && (!migrationUser || !runtimePrivilegeApply || !runtimeUser)) {
      throw new Error('Production and split-role migrations require the migration role, runtime role, and explicit ACL gate.');
    }
    const recoveryApplicationRole = process.env.TENANT_RECOVERY_APP_ROLE?.trim();
    if (splitRolesRequired && (!runtimeUser || recoveryApplicationRole !== runtimeUser)) {
      throw new Error('TENANT_RECOVERY_APP_ROLE must match DB_RUNTIME_USER for split-role migrations.');
    }
    if (splitRolesRequired && process.env.DB_USER !== migrationUser) {
      throw new Error('DB_USER must be the migration role in the isolated migration process.');
    }
    if (splitRolesRequired && runtimeUser === migrationUser) {
      throw new Error('Migration and runtime roles must be distinct before connecting to PostgreSQL.');
    }
    console.log('🔄 Inicializando conexão com banco de dados...');
    await dataSource.initialize();

    if (runtimePrivilegeApply) {
      await assertRuntimePrivilegeBootstrapMarker(dataSource);
    }
    
    console.log('🔄 Executando migrations...');
    const migrations = await runMigrationsWithRuntimeHistoryRestriction(
      dataSource,
      () => runMigrationsSafely(dataSource),
      runtimeUser,
      {
        required: Boolean(process.env.DB_MIGRATION_USER),
        migrationRole: process.env.DB_USER,
        applyRuntimePrivileges: runtimePrivilegeApply,
      },
    );
    
    if (migrations.length === 0) {
      console.log('ℹ️  Nenhuma migration pendente');
    } else {
      console.log(`✅ ${migrations.length} migration(s) executada(s):`);
      migrations.forEach(migration => {
        console.log(`   - ${migration.name}`);
      });
    }
    
    console.log('✅ Migrations concluídas com sucesso!');
  } catch (error) {
    console.error('❌ Erro ao executar migrations:', error);
    process.exitCode = 1;
  } finally {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  }
}

runMigrations();
