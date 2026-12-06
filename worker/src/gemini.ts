import { bytesToBase64 } from "./audio.ts";
import { findMebLetter, toTurkishLower } from "./curriculum.ts";
import { scoreToStars } from "./whisper.ts";
import type { AnalysisMode } from "./types.ts";

export interface GeminiEvaluation {
  isCorrect: boolean;
  score: number;
  stars: 0 | 1 | 2 | 3;
  heard: string;
  usedLetterNameInsteadOfSound: boolean;
  feedbackChild: string;
  feedbackTeacher: string;
}

interface GeminiRawAssessment {
  isCorrect?: boolean;
  score?: number;
  heard?: string;
  usedLetterNameInsteadOfSound?: boolean;
  feedbackChild?: string;
  feedbackTeacher?: string;
}

interface GeminiApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
      }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function buildMebPhonicsPrompt(target: string, mode: AnalysisMode): string {
  const normalized = toTurkishLower(target);

  if (mode === "letter") {
    const letter = findMebLetter(normalized);
    const forbidden =
      letter && letter.forbiddenLetterNames.length > 0
        ? letter.forbiddenLetterNames.map((n) => `"${n}"`).join(", ")
        : "yok";

    const nasalLiquidNote =
      normalized === "n"
        ? " /n/ (dil ucu üst diş arkasında, burundan 'nnn') ile /m/ (dudaklar kapalı 'mmm') ayrımına akustik olarak özellikle dikkat et."
        : normalized === "m"
          ? " /m/ (dudaklar kapalı, boğuk burun uğultusu 'mmm') ile /n/ ('nnn') ayrımına akustik olarak özellikle dikkat et."
          : normalized === "r"
            ? " Türkçede 6-7 yaş çocukları /r/ sesini tam titretmek yerine tek dokunuşlu yumuşak /ɾ/ çıkarabilir; belirgin /l/ veya /y/ demedikçe yumuşak /r/ sesini doğru kabul et."
            : "";

    const categoryNote =
      letter?.category === "plosive"
        ? "Bu bir patlamalı/kısa ünsüzdür. 6-7 yaş çocuğun ağzından çıkışta çok hafif kısa bir nefes/ünlü sızması doğal olabilir; belirgin biçimde harf adını (ör. 'te', 'ke', 'be', 'pe') söylemedikçe sert cezalandırma yapma."
        : letter?.category === "special"
          ? "Yumuşak g (ğ) tek başına belirgin ses çıkarmaz; çocuk sesi uzatarak veya örnek kelime içinde ('dağ' -> 'daa') gösteriyorsa olumlu değerlendir, 'yumuşak ge' diyorsa harf adını söylediğini belirt."
          : letter?.category === "continuant"
            ? `Bu ses uzatılabilen bir ünsüzdür. Çocuk harfin adını (ör. 'ne', 'le', 're', 'me', 'se') değil, saf sesi (/nnn/, /lll/, /rrr/, /mmm/, /sss/) çıkarmalıdır.${nasalLiquidNote}`
            : "Bu bir sesli harftir; çocuğun sesi kısa ya da uzatarak net biçimde çıkarması yeterlidir.";

    return [
      "Sen Türkiye'deki yeni MEB müfredatına (Türkiye Yüzyılı Maarif Modeli - Ses Esaslı İlk Okuma Yazma, A-N-E-T-İ-L sırası) hakim, 1. sınıf çocuklarıyla (6-7 yaş) çalışan uzman bir ilkokul sınıf öğretmeni ve konuşma değerlendiricisisin.",
      "",
      `HEDEF MOD: Tekil Harf Sesi`,
      `HEDEF HARF: "${letter ? letter.upper : normalized}" (küçük: "${normalized}")`,
      `BEKLENEN SES (IPA / telaffuz): ${letter ? `${letter.ipa} -> "${letter.soundCue}"` : normalized}`,
      `YASAKLI HARF ADLARI (bunları söylerse harf adı sayılır, saf ses değildir): ${forbidden}`,
      `FONETİK İPUCU: ${letter?.articulationTip ?? "Sesi net biçimde çıkar."}`,
      `KATEGORİ NOTU: ${categoryNote}`,
      "",
      "DEĞERLENDİRME KURALLARI:",
      "1. Kayıttaki sesi doğrudan AKUSTİK olarak dinle. Sadece sessizlik, nefes veya tamamen alakasız gürültü varsa score: 0-15 ve isCorrect: false ver.",
      "2. 6-7 yaş çocuk sesi tiz ve hafif peltek olabilir; çocuk doğru sesi çıkarmaya belirgin şekilde yaklaştıysa cesaretlendirici ve adil puan ver.",
      "3. Eğer çocuk beklenen saf ses yerine harfin adını söylediyse (örneğin 'n' yerine 'ne', 'l' yerine 'le', 't' yerine 'te'), usedLetterNameInsteadOfSound: true, isCorrect: false, score: 45-58 arası ver ve feedbackChild içinde nazikçe harfin adını değil sadece sesini çıkarmasını söyle.",
      "4. Çocuk hedef sesi doğru çıkardıysa isCorrect: true ve score: 75-100 arası ver.",
      "5. feedbackChild: 6-7 yaş çocuğa hitap eden, sevgi dolu, kısa (en fazla 1-2 kısa cümle), sade Türkçe bir mesaj olsun.",
      "6. feedbackTeacher: Öğretmen/veli için 1 cümlelik kısa teknik değerlendirme yaz.",
      "7. heard: Kayıtta gerçekten duyduğun sesi veya sözcüğü kısaca yaz (ör. 'nnn', 'ne', 'aaa', 'sessizlik').",
    ].join("\n");
  }

  const modeLabel = mode === "syllable" ? "Tek Hece Okuma (Kısa Akustik Analiz)" : "Kelime Okuma";
  const syllableFocus =
    mode === "syllable"
      ? "ÖNEMLİ HECE KURALI: Bu çok kısa bir tek hecedir (ör. 'ar, ra, an, na, am, ma, er, en, em'). Kaydın en başındaki ve en sonundaki yumuşak ünsüzleri (özellikle r, n, m, l, f, s, h) dikkatle dinle; r/l, n/m, a/e gibi yakın ses ayrımlarına akustik olarak odaklan ve çocuğun sesleri hafifçe uzatmasını (ör. 'aaarrr', 'aaannn', 'mmmaaa') doğru kabul et."
      : "";

  return [
    "Sen Türkiye'deki yeni MEB 1. sınıf İlk Okuma Yazma (Ses Esaslı) müfredatında uzman bir değerlendiricisin.",
    "",
    `HEDEF MOD: ${modeLabel}`,
    `HEDEF METİN: "${normalized}"`,
    ...(syllableFocus ? ["", syllableFocus] : []),
    "",
    "DEĞERLENDİRME KURALLARI:",
    "1. 6-7 yaş çocuğunun sesini akustik olarak dinle. Çocuk heceleyerek veya sesleri hafifçe uzatarak doğru okuyorsa (ör. 'aaaan-ne' -> 'anne' veya 'aaannn' -> 'an') bunu doğru kabul et ve yüksek puan ver (80-100).",
    "2. Sessizlik veya tamamen farklı bir hece/kelime varsa score: 0-30 ve isCorrect: false ver.",
    "3. Tek bir harfi yuttuysa veya karıştırdıysa (ör. 'an' yerine 'am', 'ar' yerine 'al', 'lale' yerine 'nale') 45-70 arası ver ve hangi sese dikkat etmesi gerektiğini çocuğa yumuşak bir dille anlat.",
    "4. usedLetterNameInsteadOfSound alanını hece/kelime modunda yalnızca çocuk heceyi/kelimeyi okumak yerine harf adlarını saydıysa true yap, aksi halde false yap.",
    "5. feedbackChild: 1. sınıf çocuğuna uygun, motive edici, en fazla 1-2 kısa Türkçe cümle.",
    "6. feedbackTeacher: Öğretmen/veli için 1 cümlelik kısa gözlem.",
    "7. heard: Duyduğun gerçek Türkçe telaffuzu yaz.",
  ].join("\n");
}

function clampScore(value: unknown): number {
  const num = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

/**
 * Google AI Studio Gemini Flash Audio API ile doğrudan akustik değerlendirme yapar.
 */
export async function evaluateWithGeminiAudio(options: {
  apiKey: string;
  model: string;
  audioBytes: Uint8Array;
  mimeType: string;
  target: string;
  mode: AnalysisMode;
}): Promise<GeminiEvaluation> {
  const { apiKey, model, audioBytes, mimeType, target, mode } = options;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const requestBody = {
    contents: [
      {
        role: "user",
        parts: [
          {
            text: buildMebPhonicsPrompt(target, mode),
          },
          {
            inline_data: {
              mime_type: mimeType,
              data: bytesToBase64(audioBytes),
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        properties: {
          isCorrect: { type: "BOOLEAN" },
          score: { type: "INTEGER" },
          heard: { type: "STRING" },
          usedLetterNameInsteadOfSound: { type: "BOOLEAN" },
          feedbackChild: { type: "STRING" },
          feedbackTeacher: { type: "STRING" },
        },
        required: [
          "isCorrect",
          "score",
          "heard",
          "usedLetterNameInsteadOfSound",
          "feedbackChild",
          "feedbackTeacher",
        ],
      },
    },
  };

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(requestBody),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json()) as GeminiApiResponse;

  if (!response.ok) {
    const upstreamMessage = payload?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`Gemini API hatası (${response.status}): ${upstreamMessage}`);
  }

  const rawJsonText = payload.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!rawJsonText) {
    throw new Error("Gemini API boş yanıt döndürdü.");
  }

  let parsed: GeminiRawAssessment;
  try {
    parsed = JSON.parse(rawJsonText) as GeminiRawAssessment;
  } catch {
    throw new Error("Gemini API geçerli JSON döndürmedi.");
  }

  const usedLetterName = Boolean(parsed.usedLetterNameInsteadOfSound);
  let score = clampScore(parsed.score);
  if (usedLetterName && score > 60) {
    score = 55;
  }

  const isCorrect = !usedLetterName && (Boolean(parsed.isCorrect) || score >= 75);

  return {
    isCorrect,
    score,
    stars: scoreToStars(score),
    heard: typeof parsed.heard === "string" ? parsed.heard.trim() : "",
    usedLetterNameInsteadOfSound: usedLetterName,
    feedbackChild:
      typeof parsed.feedbackChild === "string" && parsed.feedbackChild.trim()
        ? parsed.feedbackChild.trim()
        : isCorrect
          ? "Harikasın! Çok güzel söyledin!"
          : "Bir kez daha birlikte deneyelim!",
    feedbackTeacher:
      typeof parsed.feedbackTeacher === "string" && parsed.feedbackTeacher.trim()
        ? parsed.feedbackTeacher.trim()
        : `Gemini Audio değerlendirmesi tamamlandı (skor: ${score}).`,
  };
}
