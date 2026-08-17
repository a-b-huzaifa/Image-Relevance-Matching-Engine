# Capstone AI Build Log: Antigravity Pair-Programming

This log documents the iterative engineering workflow across all 8 stages of the **Capstone Image Matching Engine**, detailing what generated seamlessly, what required adaptation or correction, and architectural decisions made throughout development.

---

## Stage-by-Stage Engineering Log

### Stage 1: System Design & Persistence Layer
- **Generated Well**:
  - Comprehensive `DESIGN.md` mapping domain entities, architectural ASCII layer diagram, route specifications, and explicit non-goals.
  - SQL schema migrations (`001_init.sql`) with explicit foreign key cascades and indexes on `images.status`, `suggestions.post_id`, `suggestions.image_id`, and `ai_costs.call_type`.
  - Singleton PostgreSQL connection pool (`src/db.js`) and database seed script (`seed.js`).
- **Corrections & Adjustments**:
  - The repository's initial `.gitignore` included `DESIGN.md`, which was removed so that the design document could be tracked in version control.
  - Database connection password in `.env` was aligned with the local PostgreSQL environment, and a helper (`scripts/createDb.js`) was added to initialize the database if absent.

### Stage 2: Vision Model Integration & Cost Auditing
- **Generated Well**:
  - Robust **Zod** validation schema for the vision model response enforcing `{ subject, category, attributes (string[]), caption, confidence (0-1 float) }`.
  - Schema error handling with single-attempt retry using strict JSON formatting prompts.
  - Audit logging of inference costs to both the PostgreSQL `ai_costs` table and append-only `logs/ai-costs.jsonl`.
- **Corrections & Adjustments**:
  - The Google Generative AI API indicated that `gemini-1.5-flash` and `gemini-2.5-flash` were deprecated for new API projects. We dynamically queried the model catalog and updated the vision model to `gemini-3.6-flash`.
  - Free-tier rate limits (5 Requests Per Minute) triggered 429 quota exceptions. We updated `visionService.js` to automatically extract the retry delay from error payloads and perform exponential backoff retries without failing the batch script.

### Stage 3: Embedding Pipeline & Cosine Similarity
- **Generated Well**:
  - `src/services/embeddingService.js` generating 3072-dimensional embeddings via `gemini-embedding-001`.
  - `src/services/similarity.js` implemented as pure mathematical functions with zero external dependencies (`cosineSimilarity`, `rankImagesForPost`).
  - Unit tests in `tests/similarity.test.js` covering identical vectors, parallel vectors, orthogonal vectors, opposite vectors, zero vectors, and descending ranking order.
- **Corrections & Adjustments**:
  - Initial model check attempted `text-embedding-004`; updated to `gemini-embedding-001` which is fully supported on the active project API tier.
  - PowerShell command chaining syntax required updating from `&&` to `;`.

### Stage 4: Background Job Queue & Ingestion Orchestration
- **Generated Well**:
  - In-memory `Map` job store (`src/jobs/store.js`) with FIFO ordering and UUID identifiers.
  - Deterministic daily SHA-256 idempotency key generation (`src/jobs/idempotency.js`).
  - Background polling worker (`src/jobs/worker.js`) executing every 3 seconds with maximum 3 retry attempts and structured `[ALERT]` logging on terminal failure.
  - Asynchronous non-blocking route `POST /ingest` returning HTTP 202 in $< 10\text{ms}$.
- **Corrections & Adjustments**:
  - Standalone scripts (`embedImages.js`, `embedPosts.js`, `classifyPendingImages.js`) initially invoked `main()` and `pool.end()` at the module top level. When imported into `ingestionJob.js`, this prematurely closed the shared database pool. We encapsulated `main()` invocations inside `isMain` execution guards (`path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)`).

### Stage 5: Semantic Matching Route & Mismatch Guard
- **Generated Well**:
  - Multi-signal mismatch guard (`src/services/guardService.js`) combining similarity threshold ($\ge 0.75$), vision confidence ($\ge 0.60$), and taxonomy keyword conflict detection.
  - Matching endpoint `GET /posts/:id/images` ranking candidates and writing audit entries to `suggestions`.
  - Safe refusal behavior returning HTTP 200 with `{ match: null, reason: "..." }` when confident matches do not exist.
  - Unit test suite (`tests/guardService.test.js`) validating approval and rejection edge cases.
- **Corrections & Adjustments**:
  - None; all 5 guard unit tests passed on first run with zero regressions.

### Stage 6: Human Editorial Review API
- **Generated Well**:
  - Migration `003_add_review_note.sql` adding `review_note TEXT` to `suggestions`.
  - REST endpoints: `GET /suggestions` (with status filtering), `GET /suggestions/:id` (with joined post and image metadata), `POST /suggestions/:id/approve`, and `POST /suggestions/:id/reject`.
  - Idempotent review enforcement rejecting duplicate review attempts with HTTP 400.
- **Corrections & Adjustments**:
  - In `tests/reviewSuggestions.test.js`, the test helper was adjusted to select a completed (`done`) image record to guarantee non-null metadata types during assertions.

### Stage 7: Evaluation Dataset & Precision Benchmark
- **Generated Well**:
  - Ground-truth evaluation dataset (`eval/labels.json`).
  - Standalone evaluation script (`scripts/runEval.js`) that directly exercises production ranking and guard functions.
  - Automated output generation to `eval/results.json` reporting Top-1 precision and safety refusal breakdown.
- **Corrections & Adjustments**:
  - No significant corrections needed.

### Stage 8: Documentation & Verification
- **Generated Well**:
  - `README.md` with complete architecture diagram, setup instructions, curl lifecycle walkthrough, eval score, and limitations.
  - `capstone.yaml` specifying `run`, `seed`, `test`, `base_url`, and complete endpoint routes.
  - `EVIDENCE.md` containing raw test execution outputs and verification logs.
  - Clean `.env.example` placeholder template.

---

## Reflections & Future Improvements

1. **Persistent Job Store**: While the in-memory Map fulfilled the lightweight requirement for Stage 4, replacing it with a PostgreSQL-backed jobs table or Redis queue would provide durability across server restarts.
2. **Dynamic Quota Throttling**: The addition of automated rate-limit backoff in `visionService.js` proved essential for free-tier Google AI APIs. In a multi-worker production environment, centralized token-bucket rate limiting would be recommended.
3. **pgvector Scaling**: At the current corpus scale (~50-100 items), storing float arrays in JSONB and ranking in Node.js executed in $< 2\text{ms}$. If the corpus expands to millions of images, migrating to `pgvector` with HNSW indexes will provide sub-millisecond retrieval.
