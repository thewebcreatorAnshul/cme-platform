import { app } from './app.js';
import { config } from './config.js';
import { connectDatabase, closeDatabase } from './models.js';
try {
  connectDatabase(config.SQLITE_PATH);
  const server = app.listen(config.PORT, '0.0.0.0', () =>
    console.info(`CME API listening on 0.0.0.0:${config.PORT}`),
  );
  const stop = () =>
    server.close(() => {
      closeDatabase();
      process.exit(0);
    });
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
} catch {
  console.error('Database initialization failed. Check SQLITE_PATH and filesystem permissions.');
  process.exit(1);
}
