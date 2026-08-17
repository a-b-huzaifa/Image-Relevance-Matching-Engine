import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import pool from './src/db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXAMPLE_POSTS = [
  {
    title: 'The Behavior and Adaptations of Red Foxes in North America',
    body: 'The red fox (Vulpes vulpes) is renowned for its remarkable resourcefulness and adaptability across varied North American terrains. From boreal forests to urban edges, red foxes exhibit complex hunting techniques, such as the famous mousing jump where they detect rodent sounds beneath heavy snow before pouncing with pinpoint precision. Their social structures include solitary foraging paired with pair-bonding during winter mating seasons.',
  },
  {
    title: 'Arctic Wolf Pack Dynamics and Winter Survival Strategies',
    body: 'Enduring some of the harshest climates on Earth, arctic wolves inhabit North America’s tundra regions. Unlike southern gray wolves, arctic wolves travel across vast expanses of ice and rocky ridges in cohesive family packs. Pack coordination is essential for taking down large prey such as muskoxen and arctic hares in barren, frozen landscapes where food resources are scarce.',
  },
  {
    title: 'Foraging Ecology and Hibernation Patterns of North American Brown Bears',
    body: 'Brown bears and grizzly bears undergo dramatic physiological transformations throughout the seasonal cycle. During hyperphagia in late summer and autumn, they consume tens of thousands of calories daily—relying on seasonal salmon runs, roots, and wild berries—to build fat reserves critical for surviving extended winter torpor inside mountain dens.',
  },
];

async function seed() {
  const imagesDir = path.resolve(__dirname, 'corpus', 'images');
  console.log(`[Seed] Scanning image corpus directory: ${imagesDir}`);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Seed Example Posts
    console.log(`[Seed] Seeding ${EXAMPLE_POSTS.length} example blog posts...`);
    let postsInserted = 0;
    for (const post of EXAMPLE_POSTS) {
      // Check if post already exists by title
      const existing = await client.query('SELECT id FROM posts WHERE title = $1 LIMIT 1', [post.title]);
      if (existing.rows.length === 0) {
        await client.query(
          'INSERT INTO posts (title, body) VALUES ($1, $2)',
          [post.title, post.body]
        );
        postsInserted++;
      }
    }
    console.log(`[Seed] Inserted ${postsInserted} new posts (total cataloged: ${EXAMPLE_POSTS.length}).`);

    // 2. Scan and Seed Images from corpus/images
    const entries = await fs.readdir(imagesDir, { withFileTypes: true });
    const imageFiles = entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && /\.(jpe?g|png|webp|gif)$/i.test(entry.name))
      .map((entry) => entry.name)
      .sort();

    console.log(`[Seed] Found ${imageFiles.length} image files in corpus/images.`);

    let imagesInserted = 0;
    for (const filename of imageFiles) {
      const result = await client.query(
        `INSERT INTO images (filename, status)
         VALUES ($1, 'pending')
         ON CONFLICT (filename) DO NOTHING
         RETURNING id`,
        [filename]
      );
      if (result.rows.length > 0) {
        imagesInserted++;
      }
    }

    await client.query('COMMIT');

    const totalImagesCount = await client.query('SELECT COUNT(*)::int as count FROM images');
    const totalPostsCount = await client.query('SELECT COUNT(*)::int as count FROM posts');

    console.log(`[Seed] Seeding completed successfully.`);
    console.log(`[Seed] Summary: ${imagesInserted} new images inserted (Total in DB: ${totalImagesCount.rows[0].count}).`);
    console.log(`[Seed] Summary: ${postsInserted} new posts inserted (Total in DB: ${totalPostsCount.rows[0].count}).`);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Seed] Error during seeding, transaction rolled back:', error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
