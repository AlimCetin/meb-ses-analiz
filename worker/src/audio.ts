import type { WavEnergyMetrics } from "./types.ts";

export const MAX_AUDIO_BYTES = 2 * 1024 * 1024; // 2 MB (~1 dakikalık 16kHz mono WAV'dan fazla)
export const MIN_AUDIO_BYTES = 512;

const ALLOWED_MIME_MAP: Record<string, string> = {
  "audio/wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/mp4": "audio/mp4",
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/aac": "audio/aac",
  "audio/mpeg": "audio/mp3",
  "audio/mp3": "audio/mp3",
  "audio/webm": "audio/webm",
  "audio/ogg": "audio/ogg",
  "audio/flac": "audio/flac",
};

/**
 * Gelen MIME tipini doğrular ve Gemini/Whisper ile uyumlu temiz MIME tipine çevirir.
 */
export function normalizeAudioMimeType(rawType: string | undefined, fileName?: string): string | null {
  const baseType = (rawType ?? "").split(";")[0].trim().toLowerCase();
  if (baseType && ALLOWED_MIME_MAP[baseType]) {
    return ALLOWED_MIME_MAP[baseType];
  }

  // Bazı mobil istemciler application/octet-stream veya boş type gönderebilir; dosya uzantısından tahmin et
  if (fileName) {
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".wav")) return "audio/wav";
    if (lower.endsWith(".m4a") || lower.endsWith(".mp4")) return "audio/mp4";
    if (lower.endsWith(".mp3")) return "audio/mp3";
    if (lower.endsWith(".aac")) return "audio/aac";
    if (lower.endsWith(".webm")) return "audio/webm";
    if (lower.endsWith(".ogg")) return "audio/ogg";
    if (lower.endsWith(".flac")) return "audio/flac";
  }

  return null;
}

/**
 * Stack overflow riskine girmeden Uint8Array -> Base64 dönüşümü.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    let chunk = "";
    for (let j = 0; j < slice.length; j += 1) {
      chunk += String.fromCharCode(slice[j]);
    }
    parts.push(chunk);
  }
  return btoa(parts.join(""));
}

/**
 * 16-bit PCM WAV dosyaları için hızlı süre ve ses enerjisi (RMS/Peak) analizi.
 * Sessiz/boş kayıtları yapay zekâ kotası harcamadan yakalamak için kullanılır.
 */
export function analyzeWavEnergy(bytes: Uint8Array): WavEnergyMetrics {
  const empty: WavEnergyMetrics = {
    isPcmWav: false,
    durationSec: 0,
    rms: 0,
    peak: 0,
    sampleRate: 0,
  };

  if (bytes.byteLength < 44) return empty;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff =
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // RIFF
  const wave =
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45; // WAVE

  if (!riff || !wave) return empty;

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 1;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3],
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;

    if (chunkId === "fmt " && chunkSize >= 16 && bodyStart + 16 <= bytes.byteLength) {
      audioFormat = view.getUint16(bodyStart, true);
      numChannels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, bytes.byteLength - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || sampleRate <= 0 || dataOffset < 0 || dataSize < 2) {
    return empty;
  }

  const totalSamples = Math.floor(dataSize / 2);
  const frameCount = Math.floor(totalSamples / Math.max(1, numChannels));
  const durationSec = frameCount / sampleRate;

  let sumSq = 0;
  let peak = 0;

  for (let i = 0; i < totalSamples; i += 1) {
    const sample = view.getInt16(dataOffset + i * 2, true) / 32768;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
    sumSq += sample * sample;
  }

  const rms = totalSamples > 0 ? Math.sqrt(sumSq / totalSamples) : 0;

  return {
    isPcmWav: true,
    durationSec,
    rms,
    peak,
    sampleRate,
  };
}
