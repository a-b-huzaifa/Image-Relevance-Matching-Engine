-- Migration 003: Add review_note column to suggestions table
ALTER TABLE suggestions ADD COLUMN IF NOT EXISTS review_note TEXT;
