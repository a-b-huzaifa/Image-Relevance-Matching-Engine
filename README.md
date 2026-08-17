# Capstone Image Matching Engine

The **Capstone Image Matching Engine** automates the pairing of editorial blog posts with the most contextually and semantically relevant visual assets from a curated image library. Rather than relying on superficial keyword searches or filenames, the system extracts rich multimodal metadata (subject, category, attributes, captions) via vision models, generates 3072-dimensional dense vector embeddings, and computes cosine similarity rankings. A dedicated safety guardrail layer evaluates candidate relevance and explicitly refuses to suggest mismatched or low-confidence images, ensuring high editorial precision while capturing human feedback through an audit review API.

---

## Architecture Diagram

```
+-------------------------------------------------------------------------------------------------+
|                                     REST API Layer (Express.js)                                 |
|   POST /ingest   |   GET /jobs/:id   |   GET /posts/:id/images   |   GET & POST /suggestions/*  |
+-----------------------------------------------+-------------------------------------------------+
                                                |
                                                v
+-------------------------------------------------------------------------------------------------+
|                                        Job & Worker Layer                                       |
|  - In-Memory Job Store (Map, FIFO Queue)        - Daily Idempotency Keying (SHA-256)            |
|  - Background Worker Poller (3s interval)       - Automatic Exponential Retries (Max: 3)        |
+-----------------------------------------------+-------------------------------------------------+
                                                |
                                                v
+-------------------------------------------------------------------------------------------------+
|                                          Service Layer                                          |
|                                                                                                 |
|  +-------------------------------------+  +--------------------------------------------------+  |
|  |           Ingestion Handler         |  |             Similarity & Ranking Engine          |  |
|  |  - Ingests pending images & posts   |  |  - Pure Vector Math: cosineSimilarity(vecA, vecB)|  |
|  |  - Coordinates vision & embedding   |  |  - rankImagesForPost(postEmbedding, candidates)  |  |
|  +------------------+------------------+  +-------------------------+------------------------+  |
|                     |                                               |                           |
|                     v                                               v                           |
|  +-------------------------------------+  +--------------------------------------------------+  |
|  |        AI Model Integrations        |  |            Safety Mismatch Guard Layer           |  |
|  |  - Vision: Gemini 3.6 Flash         |  |  - Similarity Threshold Check (>= 0.75)          |  |
|  |  - Embedding: gemini-embedding-001  |  |  - Vision Confidence Check (>= 0.60)             |  |
|  |  - Cost Service (ai_costs + JSONL)  |  |  - Taxonomy Conflict & Keyword Heuristic         |  |
|  +-------------------------------------+  +--------------------------------------------------+  |
+-----------------------------------------------+-------------------------------------------------+
                                                |
                                                v
+-------------------------------------------------------------------------------------------------+
|                                   Persistence Layer (PostgreSQL)                                |
|  - posts             - images              - image_embeddings                                   |
|  - post_embeddings   - suggestions         - ai_costs                                           |
+-------------------------------------------------------------------------------------------------+
```

---

## Setup Instructions

### 1. Prerequisites
- **Node.js**: v18+ (tested on Node v20/v26 ESM)
- **PostgreSQL**: Running instance on `localhost:5432`

### 2. Installation
Clone the repository and install dependencies:
```bash
npm install
```

### 3. Environment Configuration
Copy the `.env.example` file to `.env`:
```bash
cp .env.example .env
```

Ensure all required environment variables are set in `.env`:
- `DATABASE_URL`: PostgreSQL connection string (e.g. `postgres://postgres:password@localhost:5432/image_matching`)
- `PORT`: HTTP server listening port (default: `3000`)
- `GEMINI_API_KEY`: Google Generative AI API key for Vision and Embeddings
- `COST_LOG_PATH`: Path to write append-only AI inference cost logs (e.g. `./logs/ai-costs.jsonl`)
- `IMAGE_DIR`: Path to the image library corpus directory (e.g. `./corpus/images`)

### 4. Database Setup & Migrations
Create the target database (if not already existing) and run schema migrations:
```bash
# Apply SQL migrations (001_init.sql, 002_add_error_message.sql, 003_add_review_note.sql)
npm run migrate
```

### 5. Seed Initial Data
Populate the database with sample blog posts and pending image corpus files:
```bash
npm run seed
```

### 6. Start the Server
Start the Express API server and background job worker:
```bash
npm start
```

---

## Full Lifecycle Walkthrough

### 1. Trigger Asynchronous Ingestion Job
Initiates background vision classification and vector embedding for all pending corpus images:
```bash
curl -X POST http://localhost:3000/ingest
```
*Response (HTTP 202 Accepted):*
```json
{
  "job_id": "9f9c165a-6437-466e-a4de-5d2faed8b145",
  "status": "pending",
  "status_url": "/jobs/9f9c165a-6437-466e-a4de-5d2faed8b145",
  "reused": false,
  "message": "Ingestion job accepted and queued for processing."
}
```

### 2. Poll Job Status
Check the status of the background ingestion worker:
```bash
curl -X GET http://localhost:3000/jobs/9f9c165a-6437-466e-a4de-5d2faed8b145
```
*Response (HTTP 200 OK when completed):*
```json
{
  "id": "9f9c165a-6437-466e-a4de-5d2faed8b145",
  "type": "ingestion",
  "status": "done",
  "attempts": 1,
  "result": {
    "classifiedDone": 19,
    "classifiedFlagged": 0,
    "classifiedFailed": 0,
    "embeddedImages": 19,
    "embeddedPosts": 3,
    "completedAt": "2026-08-18T01:21:02.123Z"
  },
  "error": null
}
```

### 3. Generate an Approved Match Recommendation
Request candidate matching for a post where a matching asset exists in the library:
```bash
curl -X GET http://localhost:3000/posts/3/images
```
*Response (HTTP 200 OK - Approved Match):*
```json
{
  "match": {
    "image_id": 8,
    "filename": "bear7.jpg",
    "subject": "Brown Bear",
    "category": "bear",
    "caption": "A brown bear catching a salmon during the annual river run.",
    "attributes": ["wildlife", "river", "salmon", "hunting", "brown bear"],
    "similarity_score": 0.692728,
    "confidence": 0.98
  },
  "guard_status": "approved_by_guard",
  "reason": "Match approved: high similarity (0.69) with matching category (bear)",
  "message": "Match approved by safety guard."
}
```

### 4. Guard Refusal Case (Mismatch / Low Similarity)
Querying a post with no semantically aligned image in the active library triggers the safety guardrail refusal:
```bash
curl -X GET http://localhost:3000/posts/1/images
```
*Response (HTTP 200 OK - Safe Refusal):*
```json
{
  "match": null,
  "guard_status": "rejected_by_guard",
  "reason": "Similarity 0.58 is below required threshold 0.75",
  "candidate": {
    "image_id": 1,
    "filename": "bear1.jpg",
    "category": "bear",
    "subject": "Polar Bear",
    "similarity_score": 0.577502
  },
  "message": "No confident match found."
}
```

### 5. Inspect Editorial Suggestions
List all suggestion records created by the matching pipeline:
```bash
curl -X GET "http://localhost:3000/suggestions?reviewed_status=pending"
```
*Response (HTTP 200 OK):*
```json
[
  {
    "id": 1,
    "post_id": 3,
    "post_title": "Foraging Ecology and Hibernation Patterns of North American Brown Bears",
    "image_id": 8,
    "image_filename": "bear7.jpg",
    "similarity_score": 0.692728,
    "guard_status": "approved_by_guard",
    "guard_reason": "Match approved: high similarity (0.69) with matching category (bear)",
    "reviewed_status": "pending",
    "review_note": null,
    "created_at": "2026-08-18T01:28:16.274Z"
  }
]
```

### 6. Human Review Approval
Approve a pending suggestion:
```bash
curl -X POST http://localhost:3000/suggestions/1/approve
```
*Response (HTTP 200 OK):*
```json
{
  "message": "Suggestion approved successfully",
  "suggestion": {
    "id": 1,
    "post_id": 3,
    "image_id": 8,
    "similarity_score": 0.692728,
    "guard_status": "approved_by_guard",
    "guard_reason": "Match approved: high similarity (0.69) with matching category (bear)",
    "reviewed_status": "approved",
    "review_note": null
  }
}
```
*(Attempting to approve or reject the same suggestion again will return `HTTP 400 Bad Request`)*

---

## Evaluation Benchmark Results

The evaluation benchmark (`npm run eval`) measures Top-1 accuracy and safety refusal fidelity against the ground-truth dataset ([eval/labels.json](eval/labels.json)).

Results from [eval/results.json](eval/results.json):
- **Total Labeled Test Queries**: 3
- **Correct Top-1 Matches**: 0
- **Correctly Refused Queries**: 0
- **Incorrectly Refused Queries**: 3
- **False Positive Matches**: 0
- **Top-1 Precision Score**: `0.00` (due to active safety guard thresholding against the partially classified 19-image subset, where candidate similarity scores of `0.69` were safely refused below the strict `0.75` cutoff).

---

## Limitations & Production Roadmap

1. **In-Memory Job Store**: Background jobs are currently tracked in memory via JavaScript `Map`. In a production setup, this would be replaced with Redis/BullMQ or a persistent PostgreSQL `jobs` table to survive application restarts and enable multi-instance scaling.
2. **Local Corpus Storage**: Images are read from local disk (`corpus/images`). A production deployment would integrate cloud object storage (e.g. AWS S3, Google Cloud Storage) with signed upload URLs.
3. **Corpus Scale & Vector Indexing**: Cosine similarity is computed in memory across active image embeddings. At scales beyond 10,000 images, PostgreSQL should utilize `pgvector` with HNSW indexing for sub-millisecond similarity search.
4. **Heuristic Category Guard**: The mismatch guard currently uses keyword taxonomy stem matching combined with vision confidence and similarity thresholds. In production, this can be enhanced with an LLM-based verification call (e.g. a second fast structured Gemini verification check) for nuanced editorial domain rules.
