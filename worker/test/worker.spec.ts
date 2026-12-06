import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../src/index.ts";
import { analyzeWavEnergy } from "../src/audio.ts";
import { findMebLetter, getAllMebLetters, MEB_GROUPS, toTurkishLower, toTurkishUpper } from "../src/curriculum.ts";
import { buildDeviceTtsFallback, wrapPcm16ToWav } from "../src/tts.ts";
import { scoreTranscriptAgainstTarget } from "../src/whisper.ts";
import type { AnalysisResult, StudentProgress } from "../src/types.ts";

/**
 * Testler için geçerli 16 kHz mono 16-bit PCM WAV tamponu üretir.
 * amplitude = 0 -> tam sessizlik, amplitude = 0.35 -> konuşma benzeri sinyal.
 */
function createTestWav(durationSec: number, amplitude: number, sampleRate = 16000): Uint8Array {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // AudioFormat = 1
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.sin((2 * Math.PI * 320 * i) / sampleRate) * amplitude;
    const int16 = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
    view.setInt16(44 + i * 2, int16, true);
  }

  return new Uint8Array(buffer);
}

function createAnalyzeRequest(options: {
  audioBytes: Uint8Array;
  fileName?: string;
  mimeType?: string;
  target: string;
  mode: string;
  engine?: string;
  studentId?: string;
  appKey?: string;
}): Request {
  const form = new FormData();
  const file = new File(
    [options.audioBytes],
    options.fileName ?? "test.wav",
    { type: options.mimeType ?? "audio/wav" },
  );
  form.append("audio", file);
  form.append("target", options.target);
  form.append("mode", options.mode);
  if (options.engine) form.append("engine", options.engine);
  if (options.studentId) form.append("studentId", options.studentId);

  const headers = new Headers();
  if (options.appKey) {
    headers.set("X-App-Key", options.appKey);
  }

  return new Request("https://example.test/api/analyze", {
    method: "POST",
    body: form,
    headers,
  });
}

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS practice_attempts (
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
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS target_mastery (
      student_id TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('letter', 'syllable', 'word')),
      target TEXT NOT NULL,
      best_score INTEGER NOT NULL DEFAULT 0,
      best_stars INTEGER NOT NULL DEFAULT 0,
      attempts_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      last_practiced_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (student_id, mode, target)
    )`),
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Yeni MEB Müfredatı ve Türkçe Yardımcıları", () => {
  it("29 Türkçe harfi 5 MEB grubunda eksiksiz ve doğru sırada barındırır", () => {
    expect(MEB_GROUPS).toHaveLength(5);
    expect(MEB_GROUPS.map((g) => g.code)).toEqual([
      "ANETİL",
      "OKURIM",
      "ÜSÖYDZ",
      "ÇBGCŞ",
      "PHVĞFJ",
    ]);
    expect(getAllMebLetters()).toHaveLength(29);
    expect(findMebLetter("İ")?.id).toBe("i");
    expect(findMebLetter("I")?.id).toBe("ı");
    expect(toTurkishLower("ANETİL IŞIK")).toBe("anetil ışık");
    expect(toTurkishUpper("iı")).toBe("İI");
  });

  it("Whisper transkripsiyon skorlayıcı uzatılmış çocuk seslerini ve harf adı hatasını yakalar", () => {
    const exact = scoreTranscriptAgainstTarget("anne", "anne", "word");
    expect(exact.isCorrect).toBe(true);
    expect(exact.score).toBe(100);
    expect(exact.stars).toBe(3);

    const stretched = scoreTranscriptAgainstTarget("aaannneee!", "anne", "word");
    expect(stretched.isCorrect).toBe(true);
    expect(stretched.score).toBeGreaterThanOrEqual(90);

    const letterName = scoreTranscriptAgainstTarget("ne", "n", "letter");
    expect(letterName.isCorrect).toBe(false);
    expect(letterName.usedLetterNameInsteadOfSound).toBe(true);
    expect(letterName.score).toBeLessThan(60);
  });

  it("PCM WAV enerji analizörü sessiz ve sesli kayıtları ayırt eder", () => {
    const silent = analyzeWavEnergy(createTestWav(0.8, 0));
    expect(silent.isPcmWav).toBe(true);
    expect(silent.rms).toBe(0);

    const speech = analyzeWavEnergy(createTestWav(0.8, 0.35));
    expect(speech.isPcmWav).toBe(true);
    expect(speech.durationSec).toBeCloseTo(0.8, 1);
    expect(speech.rms).toBeGreaterThan(0.1);
  });
});

describe("Cloudflare Worker HTTP Uç Noktaları", () => {
  it("GET /api/health sağlık durumunu döner", async () => {
    const res = await worker.fetch(
      new Request("https://example.test/api/health"),
      env,
      createExecutionContext(),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string; geminiConfigured: boolean };
    expect(body.status).toBe("ok");
    expect(body.service).toBe("meb-ses-analiz");
    expect(body.geminiConfigured).toBe(false);
  });

  it("GET /api/curriculum tüm grupları ve tekil grup filtresini döner", async () => {
    const allRes = await worker.fetch(
      new Request("https://example.test/api/curriculum"),
      env,
      createExecutionContext(),
    );
    expect(allRes.status).toBe(200);
    const allBody = (await allRes.json()) as { groups: typeof MEB_GROUPS };
    expect(allBody.groups).toHaveLength(5);

    const g1Res = await worker.fetch(
      new Request("https://example.test/api/curriculum?group=1"),
      env,
      createExecutionContext(),
    );
    expect(g1Res.status).toBe(200);
    const g1Body = (await g1Res.json()) as { group: { code: string } };
    expect(g1Body.group.code).toBe("ANETİL");

    const invalidRes = await worker.fetch(
      new Request("https://example.test/api/curriculum?group=9"),
      env,
      createExecutionContext(),
    );
    expect(invalidRes.status).toBe(400);
  });

  it("GET / tarayıcı test arayüzünü sunar", async () => {
    const res = await worker.fetch(
      new Request("https://example.test/"),
      env,
      createExecutionContext(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("MEB 1. Sınıf Ses Analizi");
  });

  it("POST /api/analyze sessiz WAV kaydını AI çağırmadan lokal olarak yakalar", async () => {
    const silentWav = createTestWav(0.6, 0);
    const aiSpy = vi.spyOn(env.AI, "run");
    const req = createAnalyzeRequest({
      audioBytes: silentWav,
      target: "a",
      mode: "letter",
    });

    const ctx = createExecutionContext();
    const res = await worker.fetch(req, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AnalysisResult;
    expect(body.engine).toBe("local-vad");
    expect(body.isCorrect).toBe(false);
    expect(body.score).toBe(0);
    expect(aiSpy).not.toHaveBeenCalled();
  });

  it("POST /api/analyze tekil harf modunda Gemini Audio ile harf adı vs saf ses ayrımı yapar", async () => {
    const voiceWav = createTestWav(0.7, 0.3);
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    isCorrect: false,
                    score: 52,
                    heard: "ne",
                    usedLetterNameInsteadOfSound: true,
                    feedbackChild: "Harfin adını söyledin, şimdi sadece 'nnn' diye uzatalım!",
                    feedbackTeacher: "Öğrenci /n/ fonemi yerine 'ne' harf adını telaffuz etti.",
                  }),
                },
              ],
            },
          },
        ],
      }),
    );

    const req = createAnalyzeRequest({
      audioBytes: voiceWav,
      target: "n",
      mode: "letter",
    });

    const res = await worker.fetch(
      req,
      { ...env, GEMINI_API_KEY: "test-gemini-api-key-123456" },
      createExecutionContext(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as AnalysisResult;
    expect(body.engine).toBe("gemini-audio");
    expect(body.usedLetterNameInsteadOfSound).toBe(true);
    expect(body.isCorrect).toBe(false);
    expect(body.score).toBe(52);
    expect(body.stars).toBe(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("POST /api/analyze tek hece (ör. 'ar', 'an', 'am') modunda Gemini anahtarı varsa doğrudan Gemini Audio kullanır", async () => {
    const softNasalWav = createTestWav(0.5, 0.01); // yumuşak /m/, /n/, /r/ düşük genlikli sinyal
    const aiSpy = vi.spyOn(env.AI, "run");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    isCorrect: true,
                    score: 91,
                    heard: "ar",
                    usedLetterNameInsteadOfSound: false,
                    feedbackChild: "Harika! 'ar' hecesini çok net söyledin!",
                    feedbackTeacher: "Kısa 'ar' hecesinde /r/ sesi akustik olarak doğru algılandı.",
                  }),
                },
              ],
            },
          },
        ],
      }),
    );

    const req = createAnalyzeRequest({
      audioBytes: softNasalWav,
      target: "ar",
      mode: "syllable",
    });

    const ctx = createExecutionContext();
    const res = await worker.fetch(
      req,
      { ...env, GEMINI_API_KEY: "test-gemini-api-key-123456" },
      ctx,
    );
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(200);
    const body = (await res.json()) as AnalysisResult;
    expect(body.engine).toBe("gemini-audio");
    expect(body.isCorrect).toBe(true);
    expect(body.score).toBe(91);
    expect(aiSpy).not.toHaveBeenCalled();
  });

  it("POST /api/analyze kelime modunda Workers AI Whisper kullanır ve yüksek eşleşmede Gemini çağırmaz", async () => {
    const voiceWav = createTestWav(0.9, 0.3);
    const runSpy = vi.spyOn(env.AI, "run").mockResolvedValue({ text: "Anne." });
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const req = createAnalyzeRequest({
      audioBytes: voiceWav,
      target: "anne",
      mode: "word",
    });

    const ctx = createExecutionContext();
    const res = await worker.fetch(
      req,
      { ...env, GEMINI_API_KEY: "test-gemini-api-key-123456" },
      ctx,
    );
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(200);
    const body = (await res.json()) as AnalysisResult;
    expect(body.engine).toBe("workers-ai-whisper");
    expect(body.isCorrect).toBe(true);
    expect(body.score).toBe(100);
    expect(body.stars).toBe(3);
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("POST /api/analyze kelime modunda Whisper belirsizse hibrit olarak Gemini Audio ile doğrular", async () => {
    const voiceWav = createTestWav(0.9, 0.3);
    vi.spyOn(env.AI, "run").mockResolvedValue({ text: "" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    isCorrect: true,
                    score: 88,
                    heard: "an-ne",
                    usedLetterNameInsteadOfSound: false,
                    feedbackChild: "Aferin, heceleyerek harika okudun!",
                    feedbackTeacher: "Çocuk 'anne' kelimesini heceleyerek doğru okudu.",
                  }),
                },
              ],
            },
          },
        ],
      }),
    );

    const req = createAnalyzeRequest({
      audioBytes: voiceWav,
      target: "anne",
      mode: "word",
    });

    const ctx = createExecutionContext();
    const res = await worker.fetch(
      req,
      { ...env, GEMINI_API_KEY: "test-gemini-api-key-123456" },
      ctx,
    );
    await waitOnExecutionContext(ctx);

    expect(res.status).toBe(200);
    const body = (await res.json()) as AnalysisResult;
    expect(body.engine).toBe("hybrid-whisper+gemini");
    expect(body.isCorrect).toBe(true);
    expect(body.score).toBe(88);
    expect(body.stars).toBe(3);
  });

  it("APP_API_KEY tanımlandığında yetkisiz istekleri 401 ile reddeder", async () => {
    const silentWav = createTestWav(0.5, 0);
    const unauthorizedReq = createAnalyzeRequest({
      audioBytes: silentWav,
      target: "a",
      mode: "letter",
      appKey: "yanlis-anahtar",
    });

    const unauthRes = await worker.fetch(
      unauthorizedReq,
      { ...env, APP_API_KEY: "gizli-okul-anahtari" },
      createExecutionContext(),
    );
    expect(unauthRes.status).toBe(401);

    const authorizedReq = createAnalyzeRequest({
      audioBytes: silentWav,
      target: "a",
      mode: "letter",
      appKey: "gizli-okul-anahtari",
    });
    const authRes = await worker.fetch(
      authorizedReq,
      { ...env, APP_API_KEY: "gizli-okul-anahtari" },
      createExecutionContext(),
    );
    expect(authRes.status).toBe(200);
  });

  it("Geçersiz MEB harfi gönderildiğinde 400 döner", async () => {
    const voiceWav = createTestWav(0.5, 0.3);
    const req = createAnalyzeRequest({
      audioBytes: voiceWav,
      target: "q",
      mode: "letter",
    });
    const res = await worker.fetch(req, env, createExecutionContext());
    expect(res.status).toBe(400);
  });
});

describe("Cloudflare D1 İlerleme Kaydı ve Örnek Ses Dinletme (TTS)", () => {
  it("POST /api/analyze studentId ile D1'e ilerleme kaydeder ve GET/DELETE /api/progress doğru çalışır", async () => {
    const studentId = "ogrenci_test_01";
    const voiceWav = createTestWav(0.8, 0.3);
    vi.spyOn(env.AI, "run").mockResolvedValue({ text: "anne" });

    const analyzeReq = createAnalyzeRequest({
      audioBytes: voiceWav,
      target: "anne",
      mode: "word",
      studentId,
    });
    const ctx1 = createExecutionContext();
    const analyzeRes = await worker.fetch(analyzeReq, env, ctx1);
    await waitOnExecutionContext(ctx1);
    expect(analyzeRes.status).toBe(200);
    const analyzeBody = (await analyzeRes.json()) as AnalysisResult;
    expect(analyzeBody.savedToProgress).toBe(true);
    expect(analyzeBody.stars).toBe(3);

    // İlerleme sorgusu
    const ctx2 = createExecutionContext();
    const progRes = await worker.fetch(
      new Request(`https://example.test/api/progress?studentId=${studentId}`),
      env,
      ctx2,
    );
    await waitOnExecutionContext(ctx2);
    expect(progRes.status).toBe(200);
    const progress = (await progRes.json()) as StudentProgress;
    expect(progress.studentId).toBe(studentId);
    expect(progress.totalAttempts).toBeGreaterThanOrEqual(1);
    expect(progress.wordMastery["anne"]?.bestScore).toBe(100);
    expect(progress.wordMastery["anne"]?.bestStars).toBe(3);
    expect(progress.groupSummaries).toHaveLength(5);
    expect(progress.recentAttempts[0]?.target).toBe("anne");

    // İlerleme sıfırlama
    const ctx3 = createExecutionContext();
    const delRes = await worker.fetch(
      new Request(`https://example.test/api/progress?studentId=${studentId}`, { method: "DELETE" }),
      env,
      ctx3,
    );
    await waitOnExecutionContext(ctx3);
    expect(delRes.status).toBe(200);

    const ctx4 = createExecutionContext();
    const afterDelRes = await worker.fetch(
      new Request(`https://example.test/api/progress?studentId=${studentId}`),
      env,
      ctx4,
    );
    await waitOnExecutionContext(ctx4);
    const emptyProgress = (await afterDelRes.json()) as StudentProgress;
    expect(emptyProgress.totalAttempts).toBe(0);
    expect(emptyProgress.totalStars).toBe(0);
  });

  it("GET /api/tts GEMINI_API_KEY yokken cihaz TTS yedek bilgisini 503 ile döner", async () => {
    const ctx = createExecutionContext();
    const res = await worker.fetch(
      new Request("https://example.test/api/tts?target=n&mode=letter"),
      env,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(503);
    const body = (await res.json()) as { code: string; fallbackText: string; language: string };
    expect(body.code).toBe("TTS_FALLBACK_TO_DEVICE");
    expect(body.fallbackText).toBe("nnn");
    expect(body.language).toBe("tr-TR");

    expect(buildDeviceTtsFallback("ğ", "letter").fallbackText).toContain("dağ");
  });

  it("GET /api/tts Gemini PCM çıktısını geçerli RIFF/WAVE WAV dosyasına çevirip döner", async () => {
    const samplePcm = new Uint8Array(480); // 10 ms 24kHz PCM
    const pcmBase64 = btoa(String.fromCharCode(...samplePcm));
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: "audio/L16;codec=pcm;rate=24000",
                    data: pcmBase64,
                  },
                },
              ],
            },
          },
        ],
      }),
    );

    const ctx = createExecutionContext();
    const res = await worker.fetch(
      new Request("https://example.test/api/tts?target=a&mode=letter"),
      { ...env, GEMINI_API_KEY: "test-gemini-tts-key-12345" },
      ctx,
    );
    await waitOnExecutionContext(ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("audio/wav");
    const wavBytes = new Uint8Array(await res.arrayBuffer());
    expect(wavBytes.byteLength).toBe(44 + samplePcm.byteLength);
    expect(String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3])).toBe("RIFF");
    expect(String.fromCharCode(wavBytes[8], wavBytes[9], wavBytes[10], wavBytes[11])).toBe("WAVE");

    const directWav = wrapPcm16ToWav(samplePcm, 24000, 1);
    expect(directWav.byteLength).toBe(44 + samplePcm.byteLength);
  });
});
