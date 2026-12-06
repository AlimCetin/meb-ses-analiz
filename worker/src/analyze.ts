import { analyzeWavEnergy } from "./audio.ts";
import { findMebLetter, toTurkishLower } from "./curriculum.ts";
import { evaluateWithGeminiAudio } from "./gemini.ts";
import { evaluateWithWhisper } from "./whisper.ts";
import type { AnalysisMode, AnalysisResult, EnginePreference } from "./types.ts";

export interface AnalyzeParams {
  requestId: string;
  ai: Ai;
  geminiApiKey?: string;
  geminiModel: string;
  whisperModel: string;
  audioBytes: Uint8Array;
  mimeType: string;
  target: string;
  mode: AnalysisMode;
  enginePreference: EnginePreference;
}

const MIN_SPEECH_DURATION_SEC = 0.12;
// Yumuşak burun/sürtünmeli ünsüzler (m, n, r, f, h) düşük RMS üretebildiği için eşik hassas tutulur
const MIN_SPEECH_RMS = 0.0018;

/**
 * 1. Sınıf MEB Hibrit Ses Analiz Orkestratörü:
 * - Önce 16-bit PCM WAV ise sıfır maliyetli lokal sessizlik kontrolü yapar.
 * - Tekil harf sesinde ('letter'): Birincil motor Gemini Flash Audio (akustik fonem analizi).
 * - Hece ve kelimede ('syllable' | 'word'): Birincil motor Cloudflare Workers AI Whisper v3 Turbo;
 *   sonuç belirsiz/düşükse Gemini Audio ile ikinci akustik doğrulama (hybrid-whisper+gemini).
 */
export async function analyzeChildSpeech(params: AnalyzeParams): Promise<AnalysisResult> {
  const startedAt = Date.now();
  const normalizedTarget = toTurkishLower(params.target);
  const warnings: string[] = [];

  // 1) Hızlı lokal sessizlik / boş kayıt kontrolü (sadece 16-bit PCM WAV için)
  const energy = analyzeWavEnergy(params.audioBytes);
  if (energy.isPcmWav) {
    if (energy.durationSec < MIN_SPEECH_DURATION_SEC || energy.rms < MIN_SPEECH_RMS) {
      return {
        requestId: params.requestId,
        mode: params.mode,
        target: normalizedTarget,
        isCorrect: false,
        score: 0,
        stars: 0,
        heard: "",
        usedLetterNameInsteadOfSound: false,
        feedbackChild:
          "Seni tam duyamadım! Mikrofona biraz daha yaklaşıp sesini biraz yükselterek tekrar dener misin?",
        feedbackTeacher: `Lokal ses kontrolü kaydı çok kısa veya sessiz buldu (süre: ${energy.durationSec.toFixed(2)} sn, RMS: ${energy.rms.toFixed(4)}). AI kotası harcanmadı.`,
        engine: "local-vad",
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  // Patlamalı ünsüzler veya ğ için pedagojik hatırlatma
  if (params.mode === "letter") {
    const letterMeta = findMebLetter(normalizedTarget);
    if (letterMeta?.category === "plosive") {
      warnings.push(
        `'${letterMeta.upper}' kısa patlamalı bir ünsüzdür; tekil ses denemesinin ardından '${letterMeta.sampleSyllables.slice(0, 3).join(", ")}' gibi hecelerle pekiştirilmesi önerilir.`,
      );
    } else if (letterMeta?.category === "special") {
      warnings.push(
        "'Ğ' sesi Türkçede tek başına değil önceki ünlüyü uzatarak duyulur; 'dağ, bağ, ağaç' gibi kelimelerle çalışmak daha doğru sonuç verir.",
      );
    }
  }

  const hasGeminiKey = Boolean(params.geminiApiKey && params.geminiApiKey.trim().length > 10);

  // 2) Tekil harf sesleri VE kısa tek heceler (ar, an, am, ra, na, ma...) doğrudan akustik analiz için Gemini Audio'ya gider.
  // Çok heceli kelimeler ('word') ise hızlı ve yüksek kotalı Workers AI Whisper ile başlar, belirsizse Gemini ile doğrulanır.
  const shouldUseGeminiPrimary =
    params.enginePreference === "gemini" ||
    (params.enginePreference === "auto" &&
      (params.mode === "letter" || params.mode === "syllable"));

  if (shouldUseGeminiPrimary && hasGeminiKey) {
    const geminiResult = await evaluateWithGeminiAudio({
      apiKey: params.geminiApiKey!.trim(),
      model: params.geminiModel,
      audioBytes: params.audioBytes,
      mimeType: params.mimeType,
      target: normalizedTarget,
      mode: params.mode,
    });

    return {
      requestId: params.requestId,
      mode: params.mode,
      target: normalizedTarget,
      ...geminiResult,
      engine: "gemini-audio",
      latencyMs: Date.now() - startedAt,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  if (shouldUseGeminiPrimary && !hasGeminiKey) {
    warnings.push(
      "GEMINI_API_KEY tanımlı olmadığı için Cloudflare Workers AI Whisper ile yedek analiz yapıldı. Tekil harf seslerinde en yüksek doğruluk için ücretsiz Google AI Studio anahtarını ekleyin.",
    );
  }

  // 3) Hece / Kelime (veya Whisper öncelikli mod): Cloudflare Workers AI Whisper v3 Turbo
  const whisperResult = await evaluateWithWhisper(
    params.ai,
    params.whisperModel,
    params.audioBytes,
    normalizedTarget,
    params.mode,
  );

  // 4) Hibrit doğrulama: Whisper emin değilse (ör. çocuk sesi, uzatma, kısa hece) ve Gemini anahtarı varsa akustik kontrol yap
  if (
    params.enginePreference === "auto" &&
    !whisperResult.confident &&
    hasGeminiKey
  ) {
    try {
      const geminiFallback = await evaluateWithGeminiAudio({
        apiKey: params.geminiApiKey!.trim(),
        model: params.geminiModel,
        audioBytes: params.audioBytes,
        mimeType: params.mimeType,
        target: normalizedTarget,
        mode: params.mode,
      });

      return {
        requestId: params.requestId,
        mode: params.mode,
        target: normalizedTarget,
        ...geminiFallback,
        engine: "hybrid-whisper+gemini",
        latencyMs: Date.now() - startedAt,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    } catch (fallbackError) {
      warnings.push(
        `Gemini ikincil doğrulama başarısız oldu, Whisper sonucu döndürüldü: ${
          fallbackError instanceof Error ? fallbackError.message : "Bilinmeyen hata"
        }`,
      );
    }
  }

  return {
    requestId: params.requestId,
    mode: params.mode,
    target: normalizedTarget,
    isCorrect: whisperResult.isCorrect,
    score: whisperResult.score,
    stars: whisperResult.stars,
    heard: whisperResult.heard,
    usedLetterNameInsteadOfSound: whisperResult.usedLetterNameInsteadOfSound,
    feedbackChild: whisperResult.feedbackChild,
    feedbackTeacher: whisperResult.feedbackTeacher,
    engine: "workers-ai-whisper",
    latencyMs: Date.now() - startedAt,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
