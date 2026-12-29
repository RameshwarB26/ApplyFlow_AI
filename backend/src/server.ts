import app from './app';
import { checkDatabaseConnection, closeDatabasePool } from './config/db';
import { env } from './config/env';
import { startDraftQueueWorker } from './services/draftQueue.service';

async function startServer(): Promise<void> {
  const dbStatus = await checkDatabaseConnection();

  if (dbStatus.connected) {
    console.log(`MySQL connected: ${dbStatus.host}:${dbStatus.port}/${dbStatus.database}`);
    startDraftQueueWorker();
  } else {
    console.warn(
      `MySQL not connected (${dbStatus.host}:${dbStatus.port}/${dbStatus.database}): ${dbStatus.error}`
    );
    console.warn('Server will start anyway; configure backend/.env and run "npm run db:init".');
  }

  const server = app.listen(env.port, () => {
    console.log(`Backend API listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
    console.log('Shutting down backend server...');
    server.close(async () => {
      await closeDatabasePool();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer();
