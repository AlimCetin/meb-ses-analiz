export type AnalysisMode = "letter" | "syllable" | "word";

export type EnginePreference = "auto" | "gemini" | "whisper";

export type EngineUsed =
  | "gemini-audio"
  | "workers-ai-whisper"
  | "hybrid-whisper+gemini"
  | "local-vad";

export type LetterCategory = "vowel" | "continuant" | "plosive" | "special";

export interface MebLetter {
  id: string;
  upper: string;
  group: 1 | 2 | 3 | 4 | 5;
  orderInGroup: number;
  category: LetterCategory;
  ipa: string;
  soundCue: string;
  forbiddenLetterNames: string[];
  articulationTip: string;
  sampleSyllables: string[];
  sampleWords: string[];
}

export interface MebGroup {
  group: 1 | 2 | 3 | 4 | 5;
  code: string;
  title: string;
  suggestedWeeks: number;
  letters: MebLetter[];
}

export interface AnalysisResult {
  requestId: string;
  mode: AnalysisMode;
  target: string;
  isCorrect: boolean;
  score: number;
  stars: 0 | 1 | 2 | 3;
  heard: string;
  usedLetterNameInsteadOfSound: boolean;
  feedbackChild: string;
  feedbackTeacher: string;
  engine: EngineUsed;
  latencyMs: number;
  savedToProgress?: boolean;
  warnings?: string[];
}

export interface TargetMastery {
  mode: AnalysisMode;
  target: string;
  bestScore: number;
  bestStars: number;
  attemptsCount: number;
  successCount: number;
  lastPracticedAt: string;
}

export interface PracticeAttemptRecord {
  id: string;
  mode: AnalysisMode;
  target: string;
  score: number;
  stars: number;
  isCorrect: boolean;
  usedLetterNameInsteadOfSound: boolean;
  heard: string;
  engine: string;
  createdAt: string;
}

export interface GroupProgressSummary {
  group: 1 | 2 | 3 | 4 | 5;
  code: string;
  completedLetters: number;
  totalLetters: number;
  earnedStars: number;
  maxStars: number;
  completionPercent: number;
}

export interface StudentProgress {
  studentId: string;
  totalAttempts: number;
  totalStars: number;
  masteredLetters: number;
  totalLetters: number;
  groupSummaries: GroupProgressSummary[];
  letterMastery: Record<string, TargetMastery>;
  syllableMastery: Record<string, TargetMastery>;
  wordMastery: Record<string, TargetMastery>;
  recentAttempts: PracticeAttemptRecord[];
}

export interface ErrorResponse {
  requestId: string;
  error: string;
  code: string;
}

export interface WavEnergyMetrics {
  isPcmWav: boolean;
  durationSec: number;
  rms: number;
  peak: number;
  sampleRate: number;
}
