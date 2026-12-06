import { MEB_GROUPS } from "./curriculum.ts";
import type {
  AnalysisMode,
  AnalysisResult,
  GroupProgressSummary,
  PracticeAttemptRecord,
  StudentProgress,
  TargetMastery,
} from "./types.ts";

const STUDENT_ID_PATTERN = /^[a-zA-Z0-9_-]{3,64}$/;

/**
 * Anonim öğrenci kimliğini doğrular (KVKK gereği yalnızca güvenli alfanümerik/UUID kimlik).
 */
export function sanitizeStudentId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!STUDENT_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

/**
 * Bir ses pratiği denemesini Cloudflare D1 veritabanına kaydeder ve hedef özetini günceller.
 */
export async function recordPracticeAttempt(
  db: D1Database,
  studentId: string,
  result: AnalysisResult,
): Promise<void> {
  const attemptId = result.requestId || crypto.randomUUID();
  const isCorrectInt = result.isCorrect ? 1 : 0;
  const usedLetterNameInt = result.usedLetterNameInsteadOfSound ? 1 : 0;

  await db.batch([
    db
      .prepare(
        `INSERT INTO practice_attempts (
          id, student_id, mode, target, score, stars, is_correct, used_letter_name, heard, engine
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        attemptId,
        studentId,
        result.mode,
        result.target,
        result.score,
        result.stars,
        isCorrectInt,
        usedLetterNameInt,
        result.heard,
        result.engine,
      ),
    db
      .prepare(
        `INSERT INTO target_mastery (
          student_id, mode, target, best_score, best_stars, attempts_count, success_count, last_practiced_at
        ) VALUES (?, ?, ?, ?, ?, 1, ?, datetime('now'))
        ON CONFLICT(student_id, mode, target) DO UPDATE SET
          best_score = MAX(target_mastery.best_score, excluded.best_score),
          best_stars = MAX(target_mastery.best_stars, excluded.best_stars),
          attempts_count = target_mastery.attempts_count + 1,
          success_count = target_mastery.success_count + excluded.success_count,
          last_practiced_at = datetime('now')`,
      )
      .bind(
        studentId,
        result.mode,
        result.target,
        result.score,
        result.stars,
        isCorrectInt,
      ),
  ]);
}

interface MasteryRow {
  mode: AnalysisMode;
  target: string;
  best_score: number;
  best_stars: number;
  attempts_count: number;
  success_count: number;
  last_practiced_at: string;
}

interface AttemptRow {
  id: string;
  mode: AnalysisMode;
  target: string;
  score: number;
  stars: number;
  is_correct: number;
  used_letter_name: number;
  heard: string;
  engine: string;
  created_at: string;
}

/**
 * Öğrencinin tüm MEB harf/hece/kelime ilerlemesini, grup yüzdelerini ve son denemelerini getirir.
 */
export async function getStudentProgress(
  db: D1Database,
  studentId: string,
): Promise<StudentProgress> {
  const [masteryRes, attemptsRes] = await Promise.all([
    db
      .prepare(
        `SELECT mode, target, best_score, best_stars, attempts_count, success_count, last_practiced_at
         FROM target_mastery
         WHERE student_id = ?`,
      )
      .bind(studentId)
      .all<MasteryRow>(),
    db
      .prepare(
        `SELECT id, mode, target, score, stars, is_correct, used_letter_name, heard, engine, created_at
         FROM practice_attempts
         WHERE student_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 15`,
      )
      .bind(studentId)
      .all<AttemptRow>(),
  ]);

  const letterMastery: Record<string, TargetMastery> = {};
  const syllableMastery: Record<string, TargetMastery> = {};
  const wordMastery: Record<string, TargetMastery> = {};

  let totalAttempts = 0;
  let totalStars = 0;

  for (const row of masteryRes.results ?? []) {
    const item: TargetMastery = {
      mode: row.mode,
      target: row.target,
      bestScore: row.best_score,
      bestStars: row.best_stars,
      attemptsCount: row.attempts_count,
      successCount: row.success_count,
      lastPracticedAt: row.last_practiced_at,
    };
    totalAttempts += item.attemptsCount;
    totalStars += item.bestStars;

    if (item.mode === "letter") letterMastery[item.target] = item;
    else if (item.mode === "syllable") syllableMastery[item.target] = item;
    else wordMastery[item.target] = item;
  }

  let masteredLetters = 0;
  let totalLetters = 0;

  const groupSummaries: GroupProgressSummary[] = MEB_GROUPS.map((group) => {
    let completedLetters = 0;
    let earnedStars = 0;
    const count = group.letters.length;
    totalLetters += count;

    for (const letter of group.letters) {
      const m = letterMastery[letter.id];
      if (m) {
        earnedStars += m.bestStars;
        if (m.bestScore >= 75 || m.bestStars >= 2) {
          completedLetters += 1;
          masteredLetters += 1;
        }
      }
    }

    const maxStars = count * 3;
    const completionPercent = count > 0 ? Math.round((completedLetters / count) * 100) : 0;

    return {
      group: group.group,
      code: group.code,
      completedLetters,
      totalLetters: count,
      earnedStars,
      maxStars,
      completionPercent,
    };
  });

  const recentAttempts: PracticeAttemptRecord[] = (attemptsRes.results ?? []).map((row) => ({
    id: row.id,
    mode: row.mode,
    target: row.target,
    score: row.score,
    stars: row.stars,
    isCorrect: row.is_correct === 1,
    usedLetterNameInsteadOfSound: row.used_letter_name === 1,
    heard: row.heard,
    engine: row.engine,
    createdAt: row.created_at,
  }));

  return {
    studentId,
    totalAttempts,
    totalStars,
    masteredLetters,
    totalLetters,
    groupSummaries,
    letterMastery,
    syllableMastery,
    wordMastery,
    recentAttempts,
  };
}

/**
 * Bir öğrencinin tüm ilerleme kayıtlarını sıfırlar.
 */
export async function resetStudentProgress(db: D1Database, studentId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM practice_attempts WHERE student_id = ?").bind(studentId),
    db.prepare("DELETE FROM target_mastery WHERE student_id = ?").bind(studentId),
  ]);
}
