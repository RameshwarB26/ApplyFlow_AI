import mysql, { Pool } from 'mysql2/promise';
import { env } from './env';

export interface DatabaseStatus {
  connected: boolean;
  database: string;
  host: string;
  port: number;
  error?: string;
}

export const pool: Pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  allowPublicKeyRetrieval:
    env.nodeEnv === 'development' &&
    ['localhost', '127.0.0.1', '::1'].includes(env.db.host),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  connectTimeout: 5000,
});

/**
 * Verifies connectivity to the configured MySQL database without throwing.
 */
export async function checkDatabaseConnection(): Promise<DatabaseStatus> {
  try {
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();

    return {
      connected: true,
      database: env.db.database,
      host: env.db.host,
      port: env.db.port,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown database error';
    return {
      connected: false,
      database: env.db.database,
      host: env.db.host,
      port: env.db.port,
      error: message,
    };
  }
}

export async function closeDatabasePool(): Promise<void> {
  await pool.end();
}
