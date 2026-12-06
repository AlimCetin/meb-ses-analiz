export type AnalysisMode = "letter" | "syllable" | "word";
export type EnginePreference = "auto" | "gemini" | "whisper";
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
  engine: "gemini-audio" | "workers-ai-whisper" | "hybrid-whisper+gemini" | "local-vad";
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
}

export interface HealthResponse {
  status: string;
  service: string;
  curriculum: string;
  geminiModel: string;
  geminiTtsModel?: string;
  whisperModel: string;
  geminiConfigured: boolean;
  d1Enabled?: boolean;
  authEnabled: boolean;
}

function guessAudioMeta(uri: string): { name: string; type: string } {
  const clean = uri.split("?")[0].toLowerCase();
  if (clean.endsWith(".wav")) return { name: "kayit.wav", type: "audio/wav" };
  if (clean.endsWith(".mp3")) return { name: "kayit.mp3", type: "audio/mpeg" };
  if (clean.endsWith(".webm")) return { name: "kayit.webm", type: "audio/webm" };
  if (clean.endsWith(".ogg")) return { name: "kayit.ogg", type: "audio/ogg" };
  if (clean.endsWith(".aac")) return { name: "kayit.aac", type: "audio/aac" };
  return { name: "kayit.m4a", type: "audio/mp4" };
}

function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, "");
}

function authHeaders(appApiKey?: string): Record<string, string> {
  if (appApiKey && appApiKey.trim()) {
    return { "X-App-Key": appApiKey.trim() };
  }
  return {};
}

export async function fetchHealth(apiBaseUrl: string): Promise<HealthResponse> {
  const res = await fetch(`${cleanBaseUrl(apiBaseUrl)}/api/health`);
  if (!res.ok) {
    throw new Error(`Sunucu sağlık kontrolü başarısız (HTTP ${res.status})`);
  }
  return (await res.json()) as HealthResponse;
}

export async function fetchCurriculum(apiBaseUrl: string): Promise<MebGroup[]> {
  const res = await fetch(`${cleanBaseUrl(apiBaseUrl)}/api/curriculum`);
  if (!res.ok) {
    throw new Error(`Müfredat verisi alınamadı (HTTP ${res.status})`);
  }
  const data = (await res.json()) as { groups: MebGroup[] };
  return data.groups;
}

export async function fetchStudentProgress(
  apiBaseUrl: string,
  studentId: string,
  appApiKey?: string,
): Promise<StudentProgress> {
  const res = await fetch(
    `${cleanBaseUrl(apiBaseUrl)}/api/progress?studentId=${encodeURIComponent(studentId)}`,
    { headers: authHeaders(appApiKey) },
  );
  if (!res.ok) {
    throw new Error(`İlerleme verisi alınamadı (HTTP ${res.status})`);
  }
  return (await res.json()) as StudentProgress;
}

export async function resetStudentProgressApi(
  apiBaseUrl: string,
  studentId: string,
  appApiKey?: string,
): Promise<void> {
  const res = await fetch(
    `${cleanBaseUrl(apiBaseUrl)}/api/progress?studentId=${encodeURIComponent(studentId)}`,
    {
      method: "DELETE",
      headers: authHeaders(appApiKey),
    },
  );
  if (!res.ok) {
    throw new Error(`İlerleme sıfırlanamadı (HTTP ${res.status})`);
  }
}

export function buildTtsUrl(apiBaseUrl: string, target: string, mode: AnalysisMode): string {
  return `${cleanBaseUrl(apiBaseUrl)}/api/tts?target=${encodeURIComponent(target)}&mode=${encodeURIComponent(mode)}`;
}

export async function analyzeAudioRecording(options: {
  apiBaseUrl: string;
  appApiKey?: string;
  studentId?: string;
  audioUri: string;
  target: string;
  mode: AnalysisMode;
  engine?: EnginePreference;
}): Promise<AnalysisResult> {
  const { apiBaseUrl, appApiKey, studentId, audioUri, target, mode, engine = "auto" } = options;
  const meta = guessAudioMeta(audioUri);

  const formData = new FormData();
  formData.append("audio", {
    uri: audioUri,
    name: meta.name,
    type: meta.type,
  } as unknown as Blob);
  formData.append("target", target);
  formData.append("mode", mode);
  formData.append("engine", engine);
  if (studentId) {
    formData.append("studentId", studentId);
  }

  const res = await fetch(`${cleanBaseUrl(apiBaseUrl)}/api/analyze`, {
    method: "POST",
    headers: authHeaders(appApiKey),
    body: formData,
  });

  const payload = (await res.json()) as AnalysisResult & { error?: string };
  if (!res.ok) {
    throw new Error(payload.error || `Analiz başarısız (HTTP ${res.status})`);
  }

  return payload;
}
