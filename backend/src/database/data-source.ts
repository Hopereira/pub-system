import 'dotenv/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import * as path from 'path';

// Suporta tanto DB_* (docker run direto) quanto POSTGRES_* (docker-compose mapping)
const DB_HOST = process.env.DB_HOST;
const DB_USER = process.env.DB_USER || process.env.POSTGRES_USER;
const DB_PASSWORD = process.env.DB_PASSWORD || process.env.POSTGRES_PASSWORD;
const DB_DATABASE = process.env.DB_DATABASE || process.env.POSTGRES_DB;

if (!DB_HOST || !DB_USER || !DB_PASSWORD || !DB_DATABASE) {
  const missing = [
    !DB_HOST     && 'DB_HOST',
    !DB_USER     && 'DB_USER / POSTGRES_USER',
    !DB_PASSWORD && 'DB_PASSWORD / POSTGRES_PASSWORD',
    !DB_DATABASE && 'DB_DATABASE / POSTGRES_DB',
  ].filter(Boolean);
  throw new Error(`Variáveis obrigatórias faltando: ${missing.join(', ')}`);
}

export const dataSourceOptions: DataSourceOptions = {
  type: 'postgres',
  host: DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: DB_USER,
  password: DB_PASSWORD,
  database: DB_DATABASE,
  // SSL para banco de dados cloud (DB_SSL=true)
  ssl: process.env.DB_SSL === 'true' 
    ? { rejectUnauthorized: false } 
    : false,
  extra: {
    extension: 'uuid-ossp',
  },
  // ==================== CORREÇÃO AQUI ====================
  // Este padrão simples e robusto encontra todas as entidades,
  // quer estejam em formato .ts (desenvolvimento) ou .js (produção).
  entities: [path.join(__dirname, '..', '**', '*.entity.{ts,js}')],

  // ==================== CORREÇÃO AQUI ====================
  // Migrations: usar padrão que funciona tanto em dev quanto prod
  // __dirname em dev: /usr/src/app/src/database
  // __dirname em prod: /usr/src/app/dist/database
  migrations: [
    path.join(__dirname, 'migrations', '**', '*.{ts,js}'),
  ],
  // =======================================================
  synchronize: false,
  migrationsRun: false, // Migrations rodadas via script antes do NestJS iniciar
};

const dataSource = new DataSource(dataSourceOptions);
export default dataSource;
