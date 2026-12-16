import dataSource from './database/data-source';
import { runMigrationsSafely } from './database/bootstrap';

async function runMigrations() {
  try {
    console.log('🔄 Inicializando conexão com banco de dados...');
    await dataSource.initialize();
    
    console.log('🔄 Executando migrations...');
    const migrations = await runMigrationsSafely(dataSource);
    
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
