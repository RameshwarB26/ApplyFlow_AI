import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import { env } from '../config/env';
import { runMigrations } from './migrate';

async function initializeDatabase(): Promise<void> {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const rawSql = fs.readFileSync(schemaPath, 'utf-8');

  const connection = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    multipleStatements: true,
  });

  try {
    const sqlWithConfiguredDb = rawSql.replace(/job_automation_db/g, env.db.database);
    await connection.query(sqlWithConfiguredDb);
    console.log(`Base schema for "${env.db.database}" ensured successfully.`);
  } finally {
    await connection.end();
  }

  await runMigrations();
}

initializeDatabase().catch((err) => {
  console.error('Failed to initialize database:', err instanceof Error ? err.message : err);
  process.exit(1);
});
