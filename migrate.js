import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from './src/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  const migrationsDir = path.join(__dirname, 'migrations');
  console.log(`[Migrate] Scanning migrations directory: ${migrationsDir}`);

  try {
    const files = await fs.readdir(migrationsDir);
    const sqlFiles = files
      .filter((file) => file.endsWith('.sql'))
      .sort();

    if (sqlFiles.length === 0) {
      console.log('[Migrate] No migration files found.');
      return;
    }

    console.log(`[Migrate] Found ${sqlFiles.length} migration file(s): ${sqlFiles.join(', ')}`);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (const file of sqlFiles) {
        const filePath = path.join(migrationsDir, file);
        console.log(`[Migrate] Executing ${file}...`);
        const sql = await fs.readFile(filePath, 'utf8');
        await client.query(sql);
        console.log(`[Migrate] Completed ${file}`);
      }

      await client.query('COMMIT');
      console.log('[Migrate] All migrations executed successfully.');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('[Migrate] Migration failed, transaction rolled back:', err);
      throw err;
    } finally {
      client.release();
    }
  } catch (error) {
    console.error('[Migrate] Fatal migration error:', error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

runMigrations();
