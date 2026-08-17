import 'dotenv/config';
import pg from 'pg';

async function createDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }

  // Parse connection URL to get base connection to postgres default db
  const parsed = new URL(url);
  const targetDb = parsed.pathname.replace(/^\//, '');

  // Connect to default 'postgres' database first
  parsed.pathname = '/postgres';
  const defaultClient = new pg.Client({ connectionString: parsed.toString() });

  console.log(`[CreateDB] Connecting to PostgreSQL server to verify database '${targetDb}'...`);
  await defaultClient.connect();

  try {
    const checkRes = await defaultClient.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [targetDb]
    );

    if (checkRes.rows.length === 0) {
      console.log(`[CreateDB] Database '${targetDb}' not found. Creating database...`);
      await defaultClient.query(`CREATE DATABASE "${targetDb}"`);
      console.log(`[CreateDB] Database '${targetDb}' created successfully.`);
    } else {
      console.log(`[CreateDB] Database '${targetDb}' already exists.`);
    }
  } finally {
    await defaultClient.end();
  }
}

createDatabase().catch((err) => {
  console.error('[CreateDB] Failed:', err.message);
  process.exit(1);
});
