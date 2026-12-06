import { analyzeChildSpeech } from "./analyze.ts";
import { MAX_AUDIO_BYTES, MIN_AUDIO_BYTES, normalizeAudioMimeType } from "./audio.ts";
import { findMebLetter, MEB_GROUPS, toTurkishLower } from "./curriculum.ts";
import { renderDemoHtml } from "./demoPage.ts";
import {
  getStudentProgress,
  recordPracticeAttempt,
  resetStudentProgress,
  sanitizeStudentId,
} from "./progress.ts";
import { extractAppApiKey, verifySecretToken } from "./security.ts";
import { buildDeviceTtsFallback, synthesizeWithGeminiTts } from "./tts.ts";
import type { AnalysisMode, EnginePreference, ErrorResponse } from "./types.ts";

const VALID_MODES = new Set<AnalysisMode>(["letter", "syllable", "word"]);
const VALID_ENGINES = new Set<EnginePreference>(["auto", "gemini", "whisper"]);

/**
 * Wrangler secrets (`wrangler secret put GEMINI_API_KEY`, `APP_API_KEY`) opsiyonel olarak Env üzerinde bulunur.
 */
type RuntimeEnv = Env & {
  GEMINI_API_KEY?: string;
  APP_API_KEY?: string;
};

function buildCorsHeaders(allowedOrigin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": allowedOrigin || "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-App-Key",
    "Access-Control-Max-Age": "86400",
  };
}

function jsonResponse<T>(data: T, status: number, allowedOrigin: string): Response {
  return Response.json(data, {
    status,
    headers: buildCorsHeaders(allowedOrigin),
  });
}

function errorResponse(
  requestId: string,
  error: string,
  code: string,
  status: number,
  allowedOrigin: string,
): Response {
  const body: ErrorResponse = { requestId, error, code };
  return jsonResponse(body, status, allowedOrigin);
}

async function checkOptionalAuth(
  request: Request,
  env: RuntimeEnv,
  requestId: string,
  path: string,
  allowedOrigin: string,
): Promise<Response | null> {
  const configuredAppKey = env.APP_API_KEY?.trim();
  if (!configuredAppKey) return null;

  const providedKey = extractAppApiKey(request);
  const valid = providedKey ? await verifySecretToken(providedKey, configuredAppKey) : false;
  if (!valid) {
    console.log(JSON.stringify({ message: "unauthorized request", requestId, path }));
    return errorResponse(
      requestId,
      "Yetkisiz istek. Geçerli bir X-App-Key başlığı gönderin.",
      "UNAUTHORIZED",
      401,
      allowedOrigin,
    );
  }
  return null;
}

export default {
  async fetch(request: Request, env: RuntimeEnv, ctx: ExecutionContext): Promise<Response> {
    const requestId = crypto.randomUUID();
    const url = new URL(request.url);
    const allowedOrigin = env.ALLOWED_ORIGIN || "*";

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: buildCorsHeaders(allowedOrigin),
      });
    }

    try {
      // Yerleşik tarayıcı test arayüzü
      if (request.method === "GET" && url.pathname === "/") {
        return new Response(renderDemoHtml(), {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          },
        });
      }

      // Sağlık ve yapılandırma durumu (gizli anahtar değerlerini asla döndürmez)
      if (request.method === "GET" && url.pathname === "/api/health") {
        return jsonResponse(
          {
            status: "ok",
            service: "meb-ses-analiz",
            curriculum: "MEB Türkiye Yüzyılı Maarif Modeli (ANETİL)",
            geminiModel: env.GEMINI_MODEL,
            geminiTtsModel: env.GEMINI_TTS_MODEL,
            whisperModel: env.WHISPER_MODEL,
            geminiConfigured: Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 10),
            d1Enabled: Boolean(env.DB),
            authEnabled: Boolean(env.APP_API_KEY && env.APP_API_KEY.trim().length > 0),
          },
          200,
          allowedOrigin,
        );
      }

      // Yeni MEB 1. Sınıf 5 Harf Grubu müfredat verisi
      if (request.method === "GET" && url.pathname === "/api/curriculum") {
        const groupParam = url.searchParams.get("group");
        if (groupParam) {
          const groupNum = Number(groupParam);
          const group = MEB_GROUPS.find((g) => g.group === groupNum);
          if (!group) {
            return errorResponse(
              requestId,
              "Geçersiz grup numarası. 1 ile 5 arasında bir değer gönderin.",
              "INVALID_GROUP",
              400,
              allowedOrigin,
            );
          }
          return jsonResponse({ group }, 200, allowedOrigin);
        }
        return jsonResponse(
          {
            curriculum: "MEB Türkiye Yüzyılı Maarif Modeli - 1. Sınıf İlk Okuma Yazma",
            groups: MEB_GROUPS,
          },
          200,
          allowedOrigin,
        );
      }

      // Örnek Ses Dinletme (TTS): Gemini Flash TTS + Cloudflare Edge Cache + cihaz TTS yedek metni
      if (request.method === "GET" && url.pathname === "/api/tts") {
        const authErr = await checkOptionalAuth(request, env, requestId, url.pathname, allowedOrigin);
        if (authErr) return authErr;

        const rawTarget = url.searchParams.get("target") ?? "";
        const target = toTurkishLower(rawTarget);
        const rawMode = (url.searchParams.get("mode") ?? "letter").trim().toLowerCase();

        if (!target || target.length > 40) {
          return errorResponse(
            requestId,
            "'target' parametresi boş olamaz ve en fazla 40 karakter olabilir.",
            "INVALID_TARGET",
            400,
            allowedOrigin,
          );
        }
        if (!VALID_MODES.has(rawMode as AnalysisMode)) {
          return errorResponse(
            requestId,
            "'mode' parametresi yalnızca 'letter', 'syllable' veya 'word' olabilir.",
            "INVALID_MODE",
            400,
            allowedOrigin,
          );
        }
        const mode = rawMode as AnalysisMode;

        const fallbackInfo = buildDeviceTtsFallback(target, mode);
        const hasGeminiKey = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 10);

        if (!hasGeminiKey) {
          return jsonResponse(
            {
              requestId,
              code: "TTS_FALLBACK_TO_DEVICE",
              error: "Sunucu TTS için GEMINI_API_KEY tanımlı değil; cihaz TTS kullanın.",
              ...fallbackInfo,
            },
            503,
            allowedOrigin,
          );
        }

        // Cloudflare Edge Cache: Aynı harf/hece sesi 7 gün boyunca önbellekten ücretsiz sunulur
        const voiceName = env.GEMINI_TTS_VOICE || "Kore";
        const ttsModel = env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
        const cacheUrl = new URL(url.origin);
        cacheUrl.pathname = `/__tts_cache/${encodeURIComponent(ttsModel)}/${encodeURIComponent(voiceName)}/${mode}/${encodeURIComponent(target)}`;
        const cacheKey = new Request(cacheUrl.toString(), { method: "GET" });

        const edgeCache = caches.default;
        const cachedResponse = await edgeCache.match(cacheKey);
        if (cachedResponse) {
          const hitHeaders = new Headers(cachedResponse.headers);
          for (const [k, v] of Object.entries(buildCorsHeaders(allowedOrigin))) {
            hitHeaders.set(k, v);
          }
          hitHeaders.set("X-TTS-Cache", "HIT");
          return new Response(cachedResponse.body, {
            status: 200,
            headers: hitHeaders,
          });
        }

        try {
          const { audioBytes, contentType } = await synthesizeWithGeminiTts({
            apiKey: env.GEMINI_API_KEY!.trim(),
            model: ttsModel,
            voiceName,
            target,
            mode,
          });

          const responseHeaders = new Headers(buildCorsHeaders(allowedOrigin));
          responseHeaders.set("Content-Type", contentType);
          responseHeaders.set("Cache-Control", "public, max-age=604800");
          responseHeaders.set("X-TTS-Cache", "MISS");

          const audioResponse = new Response(audioBytes, {
            status: 200,
            headers: responseHeaders,
          });

          ctx.waitUntil(edgeCache.put(cacheKey, audioResponse.clone()));
          console.log(
            JSON.stringify({
              message: "tts synthesized",
              requestId,
              mode,
              target,
              bytes: audioBytes.byteLength,
            }),
          );
          return audioResponse;
        } catch (ttsError) {
          console.error(
            JSON.stringify({
              message: "tts upstream failed, instructing device fallback",
              requestId,
              mode,
              target,
              error: ttsError instanceof Error ? ttsError.message : String(ttsError),
            }),
          );
          return jsonResponse(
            {
              requestId,
              code: "TTS_FALLBACK_TO_DEVICE",
              error: "Sunucu TTS geçici olarak yanıt veremedi; cihaz TTS kullanın.",
              ...fallbackInfo,
            },
            503,
            allowedOrigin,
          );
        }
      }

      // Öğrenci ilerleme özeti (Cloudflare D1)
      if (request.method === "GET" && url.pathname === "/api/progress") {
        const authErr = await checkOptionalAuth(request, env, requestId, url.pathname, allowedOrigin);
        if (authErr) return authErr;

        const studentId = sanitizeStudentId(url.searchParams.get("studentId"));
        if (!studentId) {
          return errorResponse(
            requestId,
            "Geçerli bir 'studentId' parametresi gönderin (3-64 karakter, harf/rakam/_/-).",
            "INVALID_STUDENT_ID",
            400,
            allowedOrigin,
          );
        }

        const progress = await getStudentProgress(env.DB, studentId);
        return jsonResponse(progress, 200, allowedOrigin);
      }

      // Öğrenci ilerlemesini sıfırlama (Cloudflare D1)
      if (request.method === "DELETE" && url.pathname === "/api/progress") {
        const authErr = await checkOptionalAuth(request, env, requestId, url.pathname, allowedOrigin);
        if (authErr) return authErr;

        const studentId = sanitizeStudentId(url.searchParams.get("studentId"));
        if (!studentId) {
          return errorResponse(
            requestId,
            "Geçerli bir 'studentId' parametresi gönderin.",
            "INVALID_STUDENT_ID",
            400,
            allowedOrigin,
          );
        }

        await resetStudentProgress(env.DB, studentId);
        console.log(JSON.stringify({ message: "student progress reset", requestId, studentId }));
        return jsonResponse({ ok: true, studentId }, 200, allowedOrigin);
      }

      // Ses analizi uç noktası
      if (request.method === "POST" && url.pathname === "/api/analyze") {
        const authErr = await checkOptionalAuth(request, env, requestId, url.pathname, allowedOrigin);
        if (authErr) return authErr;

        const contentLengthHeader = request.headers.get("Content-Length");
        if (contentLengthHeader) {
          const contentLength = Number(contentLengthHeader);
          if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 64 * 1024) {
            return errorResponse(
              requestId,
              "Ses dosyası çok büyük. En fazla 2 MB gönderilebilir.",
              "PAYLOAD_TOO_LARGE",
              413,
              allowedOrigin,
            );
          }
        }

        const contentType = request.headers.get("Content-Type") ?? "";
        if (!contentType.toLowerCase().includes("multipart/form-data")) {
          return errorResponse(
            requestId,
            "İstek multipart/form-data formatında olmalı (audio, target, mode alanları ile).",
            "INVALID_CONTENT_TYPE",
            400,
            allowedOrigin,
          );
        }

        const formData = await request.formData();
        const audioField = formData.get("audio");
        const rawTarget = formData.get("target");
        const rawMode = formData.get("mode");
        const rawEngine = formData.get("engine");
        const rawStudentId = formData.get("studentId");

        if (!(audioField instanceof File)) {
          return errorResponse(
            requestId,
            "'audio' alanında geçerli bir ses dosyası bulunamadı.",
            "MISSING_AUDIO",
            400,
            allowedOrigin,
          );
        }

        if (audioField.size < MIN_AUDIO_BYTES) {
          return errorResponse(
            requestId,
            "Ses kaydı çok kısa veya boş görünüyor.",
            "AUDIO_TOO_SMALL",
            400,
            allowedOrigin,
          );
        }

        if (audioField.size > MAX_AUDIO_BYTES) {
          return errorResponse(
            requestId,
            "Ses dosyası 2 MB sınırını aşıyor.",
            "PAYLOAD_TOO_LARGE",
            413,
            allowedOrigin,
          );
        }

        const normalizedMime = normalizeAudioMimeType(audioField.type, audioField.name);
        if (!normalizedMime) {
          return errorResponse(
            requestId,
            `Desteklenmeyen ses formatı (${audioField.type || audioField.name}). WAV, M4A, MP3 veya WebM gönderin.`,
            "UNSUPPORTED_AUDIO_FORMAT",
            400,
            allowedOrigin,
          );
        }

        const target = typeof rawTarget === "string" ? toTurkishLower(rawTarget) : "";
        if (!target || target.length > 40) {
          return errorResponse(
            requestId,
            "'target' alanı boş olamaz ve en fazla 40 karakter olabilir.",
            "INVALID_TARGET",
            400,
            allowedOrigin,
          );
        }

        const modeCandidate =
          typeof rawMode === "string" && rawMode.trim() ? rawMode.trim().toLowerCase() : "letter";
        if (!VALID_MODES.has(modeCandidate as AnalysisMode)) {
          return errorResponse(
            requestId,
            "'mode' alanı yalnızca 'letter', 'syllable' veya 'word' olabilir.",
            "INVALID_MODE",
            400,
            allowedOrigin,
          );
        }
        const mode = modeCandidate as AnalysisMode;

        if (mode === "letter" && !findMebLetter(target)) {
          return errorResponse(
            requestId,
            `'${target}' geçerli bir Türkçe MEB alfabesi harfi değil.`,
            "UNKNOWN_MEB_LETTER",
            400,
            allowedOrigin,
          );
        }

        const engineCandidate =
          typeof rawEngine === "string" && rawEngine.trim()
            ? rawEngine.trim().toLowerCase()
            : "auto";
        if (!VALID_ENGINES.has(engineCandidate as EnginePreference)) {
          return errorResponse(
            requestId,
            "'engine' alanı yalnızca 'auto', 'gemini' veya 'whisper' olabilir.",
            "INVALID_ENGINE",
            400,
            allowedOrigin,
          );
        }
        const enginePreference = engineCandidate as EnginePreference;

        const studentId =
          typeof rawStudentId === "string" ? sanitizeStudentId(rawStudentId) : null;

        const audioBytes = new Uint8Array(await audioField.arrayBuffer());

        const result = await analyzeChildSpeech({
          requestId,
          ai: env.AI,
          geminiApiKey: env.GEMINI_API_KEY,
          geminiModel: env.GEMINI_MODEL || "gemini-flash-latest",
          whisperModel: env.WHISPER_MODEL || "@cf/openai/whisper-large-v3-turbo",
          audioBytes,
          mimeType: normalizedMime,
          target,
          mode,
          enginePreference,
        });

        // Sessiz/yanlışlıkla basılan kayıtlar hariç gerçek denemeleri D1'e kaydet
        if (studentId && env.DB && result.engine !== "local-vad") {
          try {
            await recordPracticeAttempt(env.DB, studentId, result);
            result.savedToProgress = true;
          } catch (dbErr) {
            console.error(
              JSON.stringify({
                message: "failed to persist practice attempt to D1",
                requestId,
                studentId,
                error: dbErr instanceof Error ? dbErr.message : String(dbErr),
              }),
            );
            result.savedToProgress = false;
          }
        }

        console.log(
          JSON.stringify({
            message: "speech analysis completed",
            requestId,
            mode: result.mode,
            target: result.target,
            score: result.score,
            isCorrect: result.isCorrect,
            usedLetterNameInsteadOfSound: result.usedLetterNameInsteadOfSound,
            engine: result.engine,
            latencyMs: result.latencyMs,
            savedToProgress: Boolean(result.savedToProgress),
            audioBytes: audioBytes.byteLength,
          }),
        );

        return jsonResponse(result, 200, allowedOrigin);
      }

      return errorResponse(requestId, "Uç nokta bulunamadı.", "NOT_FOUND", 404, allowedOrigin);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(
        JSON.stringify({
          message: "unhandled worker error",
          requestId,
          method: request.method,
          path: url.pathname,
          error: errorMessage,
        }),
      );
      return errorResponse(
        requestId,
        "Ses analizi sırasında beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.",
        "INTERNAL_ERROR",
        500,
        allowedOrigin,
      );
    }
  },
} satisfies ExportedHandler<RuntimeEnv>;
