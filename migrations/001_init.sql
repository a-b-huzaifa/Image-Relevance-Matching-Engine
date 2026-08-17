-- Migration Tool Choice:
-- We use standard, idempotent SQL migration scripts executed via a lightweight transactional runner (migrate.js).
-- For this service, raw SQL provides transparent DDL definitions, atomic transactional execution,
-- portability across environments, and eliminates heavy ORM/migration framework dependencies.

-- 1. Posts Table
CREATE TABLE IF NOT EXISTS posts (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Images Table
CREATE TABLE IF NOT EXISTS images (
    id SERIAL PRIMARY KEY,
    filename VARCHAR(255) NOT NULL UNIQUE,
    subject VARCHAR(255),
    category VARCHAR(100),
    attributes JSONB,
    caption TEXT,
    confidence NUMERIC,
    status VARCHAR(50) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Image Embeddings Table
-- Embedding Storage Choice:
-- Embeddings are stored as JSONB arrays of floating-point numbers.
-- At this corpus scale (~50-100 items), storing as JSONB / floating-point arrays ensures zero external
-- extension dependencies (such as pgvector) while maintaining full compatibility across all PostgreSQL
-- distributions and hosting providers. Vector calculations (e.g. cosine distance) can be performed efficiently
-- in memory in Node.js or via array math.
CREATE TABLE IF NOT EXISTS image_embeddings (
    id SERIAL PRIMARY KEY,
    image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    embedding JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Post Embeddings Table
CREATE TABLE IF NOT EXISTS post_embeddings (
    id SERIAL PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    embedding JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Suggestions Table
CREATE TABLE IF NOT EXISTS suggestions (
    id SERIAL PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    similarity_score NUMERIC,
    guard_status VARCHAR(50) CHECK (guard_status IN ('approved_by_guard', 'rejected_by_guard')),
    guard_reason TEXT,
    reviewed_status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (reviewed_status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. AI Costs Table
CREATE TABLE IF NOT EXISTS ai_costs (
    id SERIAL PRIMARY KEY,
    call_type VARCHAR(50) NOT NULL,
    model_name VARCHAR(100) NOT NULL,
    cost_estimate NUMERIC(10, 6),
    related_image_id INTEGER REFERENCES images(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Required Indexes
CREATE INDEX IF NOT EXISTS idx_images_status ON images(status);
CREATE INDEX IF NOT EXISTS idx_suggestions_post_id ON suggestions(post_id);
CREATE INDEX IF NOT EXISTS idx_suggestions_image_id ON suggestions(image_id);
CREATE INDEX IF NOT EXISTS idx_ai_costs_call_type ON ai_costs(call_type);
