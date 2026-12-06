-- Yeni MEB 1. Sınıf Ses Analizi - Cloudflare D1 İlk Şema
-- KVKK uyumlu: Yalnızca anonim öğrenci kimliği ve skor özeti tutulur; ses kaydı saklanmaz.

CREATE TABLE IF NOT EXISTS practice_attempts (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('letter', 'syllable', 'word')),
  target TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  stars INTEGER NOT NULL CHECK (stars >= 0 AND stars <= 3),
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  used_letter_name INTEGER NOT NULL DEFAULT 0 CHECK (used_letter_name IN (0, 1)),
  heard TEXT NOT NULL DEFAULT '',
  engine TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_attempts_student_created
  ON practice_attempts(student_id, created_at DESC);

CREATE TABLE IF NOT EXISTS target_mastery (
  student_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('letter', 'syllable', 'word')),
  target TEXT NOT NULL,
  best_score INTEGER NOT NULL DEFAULT 0,
  best_stars INTEGER NOT NULL DEFAULT 0,
  attempts_count INTEGER NOT NULL DEFAULT 0,
  success_count INTEGER NOT NULL DEFAULT 0,
  last_practiced_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (student_id, mode, target)
);

CREATE INDEX IF NOT EXISTS idx_mastery_student
  ON target_mastery(student_id);
