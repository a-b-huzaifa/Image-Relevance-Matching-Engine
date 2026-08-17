import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from './src/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigrations() {
  const migrationPath = path.join(__dirname, 'migrations', '001_init.sql');
  console.log(`[Migrate] Reading migration file: ${migrationPath}`);

  try {
    const sql = await fs.readFile(migrationPath, 'utf8');
    console.log('[Migrate] Connecting to database and running migration...');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
      console.log('[Migrate] Migration executed successfully: 001_init.sql');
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
