import { config } from './config.js';
import { connectDatabase, closeDatabase } from './db.js';
try {
  connectDatabase(config.SQLITE_PATH);
  console.info('SQLite database initialized and migrations applied.');
} catch {
  console.error('SQLite initialization failed. Check SQLITE_PATH and filesystem permissions.');
  process.exitCode = 1;
} finally {
  closeDatabase();
}
