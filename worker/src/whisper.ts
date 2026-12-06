import { findMebLetter, toTurkishLower } from "./curriculum.ts";
import { bytesToBase64 } from "./audio.ts";
import type { AnalysisMode } from "./types.ts";

export interface WhisperEvaluation {
  isCorrect: boolean;
  score: number;
  stars: 0 | 1 | 2 | 3;
  heard: string;
  usedLetterNameInsteadOfSound: boolean;
  feedbackChild: string;
  feedbackTeacher: string;
  confident: boolean;
}

/**
 * Türkçe metni noktalama işaretlerinden arındırır ve küçük harfe indirger.
 */
export function normalizeTurkishSpeech(text: string): string {
  return toTurkishLower(text)
    .replace(/[^a-zçğıöşü\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 1. sınıf çocukları sesleri uzatarak söyleyebildiği için ("aaannneee" -> "ane")
 * ardışık tekrar eden harfleri tekilleştirerek karşılaştırma kolaylığı sağlar.
 */
export function collapseRepeatedChars(text: string): string {
  return text.replace(/([a-zçğıöşü])\1+/g, "$1");
}

/**
 * İki Türkçe metin arasındaki Levenshtein mesafesini hesaplar.
 */
export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);

  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }

  return prev[n];
}

/**
 * Türkçe yakın sesler (ör. i/ı, o/ö, u/ü, s/ş, c/ç, r/l) için daha adil benzerlik skoru.
 */
function foldTurkishNearHomophones(text: string): string {
  return text
    .replace(/ı/g, "i")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ç/g, "c")
    .replace(/ğ/g, "");
}

export function scoreToStars(score: number): 0 | 1 | 2 | 3 {
  if (score >= 85) return 3;
  if (score >= 65) return 2;
  if (score >= 45) return 1;
  return 0;
}

/**
 * Whisper'dan dönen transkripsiyonu hedef harf/hece/kelime ile karşılaştırır.
 */
export function scoreTranscriptAgainstTarget(
  rawTranscript: string,
  target: string,
  mode: AnalysisMode,
): WhisperEvaluation {
  const normalizedTarget = normalizeTurkishSpeech(target);
  const normalizedHeard = normalizeTurkishSpeech(rawTranscript);

  if (!normalizedHeard) {
    return {
      isCorrect: false,
      score: 0,
      stars: 0,
      heard: "",
      usedLetterNameInsteadOfSound: false,
      feedbackChild: "Sesini tam duyamadım, biraz daha net ve yüksek sesle dener misin?",
      feedbackTeacher: "Whisper boş metin döndürdü (ses çok kısa veya gürültülü olabilir).",
      confident: false,
    };
  }

  // Tekil harf modunda yasaklı harf adı söylendiyse yakala (ör. "n" için "ne")
  if (mode === "letter") {
    const letterMeta = findMebLetter(normalizedTarget);
    const words = normalizedHeard.split(" ");
    if (
      letterMeta &&
      letterMeta.forbiddenLetterNames.length > 0 &&
      words.some((w) => letterMeta.forbiddenLetterNames.includes(w))
    ) {
      return {
        isCorrect: false,
        score: 48,
        stars: 1,
        heard: normalizedHeard,
        usedLetterNameInsteadOfSound: true,
        feedbackChild: `Harfin adını söyledin! Şimdi sadece '${letterMeta.soundCue}' sesini çıkaralım.`,
        feedbackTeacher: `Öğrenci '${letterMeta.upper}' harfinin sesi yerine harf adını ('${normalizedHeard}') söyledi.`,
        confident: true,
      };
    }
  }

  // Birden fazla kelime geldiyse hedefe en yakın parçayı seç
  const candidates = Array.from(
    new Set([normalizedHeard, ...normalizedHeard.split(" "), normalizedHeard.replace(/\s+/g, "")]),
  ).filter(Boolean);

  let bestScore = 0;
  let bestCandidate = normalizedHeard;

  const targetCollapsed = collapseRepeatedChars(normalizedTarget);
  const targetFolded = foldTurkishNearHomophones(targetCollapsed);

  for (const candidate of candidates) {
    if (candidate === normalizedTarget) {
      bestScore = 100;
      bestCandidate = candidate;
      break;
    }

    const candCollapsed = collapseRepeatedChars(candidate);
    if (candCollapsed === targetCollapsed) {
      if (94 > bestScore) {
        bestScore = 94;
        bestCandidate = candidate;
      }
      continue;
    }

    // Kısa hecelerde Whisper bazen sona ekstra boşluk/nefes harfi koyabilir
    const distance = levenshteinDistance(candCollapsed, targetCollapsed);
    const maxLen = Math.max(candCollapsed.length, targetCollapsed.length, 1);
    const similarityScore = Math.round(Math.max(0, (1 - distance / maxLen) * 100));

    let candidateScore = similarityScore;

    // Yakın Türkçe seslerde (ör. ü/u, ö/o, ı/i) 1. sınıf telaffuzu için kısmi kredi
    if (foldTurkishNearHomophones(candCollapsed) === targetFolded && candidateScore < 76) {
      candidateScore = 76;
    }

    if (candidateScore > bestScore) {
      bestScore = candidateScore;
      bestCandidate = candidate;
    }
  }

  const isCorrect = bestScore >= 75;
  const stars = scoreToStars(bestScore);

  let feedbackChild: string;
  let feedbackTeacher: string;

  if (bestScore >= 90) {
    feedbackChild = "Harikasın! Çok güzel ve net söyledin!";
    feedbackTeacher = `Hedef '${normalizedTarget}' ile tam/çok yakın eşleşme ('${bestCandidate}').`;
  } else if (bestScore >= 75) {
    feedbackChild = "Aferin! Doğru söyledin, bir kez daha netçe tekrar edelim mi?";
    feedbackTeacher = `Hedef '${normalizedTarget}' için kabul edilebilir eşleşme ('${bestCandidate}', skor: ${bestScore}).`;
  } else if (bestScore >= 45) {
    feedbackChild = `Çok yaklaştın! Şimdi '${normalizedTarget}' sesini biraz daha dikkatli söyleyelim.`;
    feedbackTeacher = `Kısmi eşleşme: hedef '${normalizedTarget}', duyulan '${bestCandidate}' (skor: ${bestScore}).`;
  } else {
    feedbackChild = `Hadi tekrar deneyelim! Hedefimiz: '${normalizedTarget}'.`;
    feedbackTeacher = `Eşleşme düşük: hedef '${normalizedTarget}', duyulan '${bestCandidate}'.`;
  }

  return {
    isCorrect,
    score: bestScore,
    stars,
    heard: normalizedHeard,
    usedLetterNameInsteadOfSound: false,
    feedbackChild,
    feedbackTeacher,
    // 75+ ise Whisper sonucundan eminiz; altı ise Gemini Audio'ya doğrulatmak faydalıdır
    confident: bestScore >= 75,
  };
}

/**
 * Cloudflare Workers AI (@cf/openai/whisper-large-v3-turbo) ile ses transkripsiyonu ve skorlama.
 */
export async function evaluateWithWhisper(
  ai: Ai,
  whisperModel: string,
  audioBytes: Uint8Array,
  target: string,
  mode: AnalysisMode,
): Promise<WhisperEvaluation> {
  const normalizedTarget = normalizeTurkishSpeech(target);
  const base64Audio = bytesToBase64(audioBytes);

  const initialPrompt =
    mode === "letter"
      ? `Türkçe 1. sınıf ses çalışması. Hedef harf sesi: ${normalizedTarget}.`
      : `Türkçe 1. sınıf hece ve kelime okuma çalışması. Hedef: ${normalizedTarget}.`;

  let rawText = "";

  if (whisperModel === "@cf/openai/whisper") {
    const response = await ai.run("@cf/openai/whisper", {
      audio: [...audioBytes],
    });
    rawText = typeof response?.text === "string" ? response.text : "";
  } else {
    // vad_filter: false -> r, n, m, l, f, h gibi yumuşak ünsüzler ve 2 harfli kısa heceler kırpılmasın
    const response = await ai.run("@cf/openai/whisper-large-v3-turbo", {
      audio: base64Audio,
      task: "transcribe",
      language: "tr",
      initial_prompt: initialPrompt,
      vad_filter: false,
    });
    rawText = typeof response?.text === "string" ? response.text : "";
  }

  return scoreTranscriptAgainstTarget(rawText, normalizedTarget, mode);
}
