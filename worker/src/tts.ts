import { findMebLetter, toTurkishLower } from "./curriculum.ts";
import type { AnalysisMode } from "./types.ts";

interface GeminiTtsApiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        inlineData?: {
          mimeType?: string;
          data?: string;
        };
        inline_data?: {
          mime_type?: string;
          data?: string;
        };
      }>;
    };
  }>;
  error?: {
    code?: number;
    message?: string;
  };
}

export interface TtsFallbackInfo {
  fallbackText: string;
  speechRate: number;
  language: "tr-TR";
}

/**
 * Cihaz içi çevrimdışı TTS (expo-speech / Web speechSynthesis) için en uygun Türkçe telaffuz metnini döner.
 */
export function buildDeviceTtsFallback(target: string, mode: AnalysisMode): TtsFallbackInfo {
  const normalized = toTurkishLower(target);
  if (mode === "letter") {
    const letter = findMebLetter(normalized);
    if (letter) {
      if (letter.category === "vowel") {
        return { fallbackText: letter.soundCue, speechRate: 0.72, language: "tr-TR" };
      }
      if (letter.category === "continuant") {
        return { fallbackText: letter.soundCue, speechRate: 0.72, language: "tr-TR" };
      }
      if (letter.category === "special") {
        return { fallbackText: "dağ, ağaç", speechRate: 0.78, language: "tr-TR" };
      }
      return {
        fallbackText: `${normalized}, ${letter.sampleSyllables[0] ?? normalized}`,
        speechRate: 0.75,
        language: "tr-TR",
      };
    }
  }
  return {
    fallbackText: normalized,
    speechRate: mode === "syllable" ? 0.76 : 0.82,
    language: "tr-TR",
  };
}

function buildGeminiTtsPrompt(target: string, mode: AnalysisMode): string {
  const normalized = toTurkishLower(target);
  if (mode === "letter") {
    const letter = findMebLetter(normalized);
    if (letter?.category === "special") {
      return "Sıcak ve neşeli bir Türk 1. sınıf öğretmeni gibi çok net ve yavaş seslendir: dağ ... bağ ... ağaç";
    }
    if (letter?.category === "plosive") {
      return `Sıcak ve net bir Türk 1. sınıf öğretmeni gibi seslendir. Harfin adını (${letter.forbiddenLetterNames.join(", ")}) KESİNLİKLE söyleme. Yalnızca kısa '${letter.id}' sesini çıkar, ardından bir duraklama yap ve '${letter.sampleSyllables[0] ?? letter.id}' hecesini yavaşça oku.`;
    }
    return `Sıcak ve neşeli bir Türk 1. sınıf öğretmeni gibi seslendir. Harfin adını (${letter?.forbiddenLetterNames.join(", ") || "harf adı"}) KESİNLİKLE söyleme; sadece saf Türkçe '${letter?.soundCue ?? normalized}' (${letter?.ipa ?? normalized}) sesini net ve uzatarak tek seferde çıkar.`;
  }

  const label = mode === "syllable" ? "heceyi" : "kelimeyi";
  return `Sıcak, sabırlı ve çok net konuşan bir Türk 1. sınıf öğretmeni gibi şu Türkçe ${label} yavaşça ve anlaşılır şekilde tek seferde oku: ${normalized}`;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseSampleRate(mimeType: string): number {
  const match = /rate=(\d+)/i.exec(mimeType);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return 24000;
}

/**
 * Gemini TTS'in döndürdüğü ham 16-bit PCM (L16) verisini tüm tarayıcı ve mobil oynatıcıların
 * doğrudan çalabileceği standart 44-byte RIFF/WAVE dosyasına dönüştürür.
 */
export function wrapPcm16ToWav(pcmBytes: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const dataSize = pcmBytes.byteLength;
  const wav = new Uint8Array(44 + dataSize);
  const view = new DataView(wav.buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true); // ByteRate
  view.setUint16(32, channels * 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeAscii(36, "data");
  view.setUint32(40, dataSize, true);

  wav.set(pcmBytes, 44);
  return wav;
}

/**
 * Google AI Studio Gemini Flash TTS ile 1. sınıf öğretmen tonunda örnek Türkçe WAV sesi üretir.
 */
export async function synthesizeWithGeminiTts(options: {
  apiKey: string;
  model: string;
  voiceName: string;
  target: string;
  mode: AnalysisMode;
}): Promise<{ audioBytes: Uint8Array; contentType: string }> {
  const { apiKey, model, voiceName, target, mode } = options;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: buildGeminiTtsPrompt(target, mode) }],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceName || "Kore",
            },
          },
        },
      },
    }),
    signal: AbortSignal.timeout(15_000),
  });

  const payload = (await response.json()) as GeminiTtsApiResponse;
  if (!response.ok) {
    const upstreamMsg = payload?.error?.message ?? `HTTP ${response.status}`;
    throw new Error(`Gemini TTS hatası (${response.status}): ${upstreamMsg}`);
  }

  const parts = payload.candidates?.[0]?.content?.parts ?? [];
  const audioPart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
  const rawBase64 = audioPart?.inlineData?.data ?? audioPart?.inline_data?.data;
  const rawMime = (
    audioPart?.inlineData?.mimeType ??
    audioPart?.inline_data?.mime_type ??
    "audio/L16;codec=pcm;rate=24000"
  ).toLowerCase();

  if (!rawBase64) {
    throw new Error("Gemini TTS ses verisi döndürmedi.");
  }

  const rawBytes = base64ToBytes(rawBase64);

  // Eğer doğrudan WAV/MP3 döndüyse olduğu gibi kullan; L16/PCM ise WAV başlığı ekle
  if (rawMime.includes("wav") || rawMime.includes("mpeg") || rawMime.includes("mp3")) {
    return {
      audioBytes: rawBytes,
      contentType: rawMime.split(";")[0],
    };
  }

  const sampleRate = parseSampleRate(rawMime);
  return {
    audioBytes: wrapPcm16ToWav(rawBytes, sampleRate, 1),
    contentType: "audio/wav",
  };
}
