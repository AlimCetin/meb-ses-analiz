import { useCallback, useEffect, useState } from "react";
import { buildTtsUrl, type AnalysisMode, type MebLetter } from "../api/speechApi";
import { MebAudio } from "../native/mebAudio";

function buildLocalFallbackText(
  letter: MebLetter,
  target: string,
  mode: AnalysisMode,
): { text: string; rate: number } {
  if (mode === "letter") {
    if (letter.category === "special") {
      return { text: "dağ, ağaç", rate: 0.78 };
    }
    if (letter.category === "plosive") {
      return {
        text: `${letter.id}, ${letter.sampleSyllables[0] ?? letter.id}`,
        rate: 0.75,
      };
    }
    return { text: letter.soundCue, rate: 0.72 };
  }
  return { text: target, rate: mode === "syllable" ? 0.76 : 0.82 };
}

/**
 * Bare React Native örnek ses dinletme hook'u:
 * 1) Önce Cloudflare Worker /api/tts (Gemini Öğretmen Sesi + Edge Cache) dener.
 * 2) Çevrimdışıysa veya anahtar yoksa yerli Android/iOS Türkçe TTS ile anında seslendirir.
 */
export function useSamplePlayer() {
  const [isPlayingSample, setIsPlayingSample] = useState(false);

  const playSample = useCallback(
    async (options: {
      apiBaseUrl: string;
      appApiKey?: string;
      geminiConfigured: boolean;
      letter: MebLetter;
      target: string;
      mode: AnalysisMode;
    }) => {
      const { apiBaseUrl, appApiKey, geminiConfigured, letter, target, mode } = options;
      setIsPlayingSample(true);
      await MebAudio.stopPlayback().catch(() => {});

      const localFallback = buildLocalFallbackText(letter, target, mode);

      try {
        if (geminiConfigured) {
          const ttsUrl = buildTtsUrl(apiBaseUrl, target, mode);
          try {
            await MebAudio.playUrl(ttsUrl, appApiKey);
            return;
          } catch {
            // Sunucu TTS yanıt vermezse cihaz içi Türkçe TTS'e düş
          }
        }
        await MebAudio.speakOffline(localFallback.text, localFallback.rate);
      } catch {
        // Cihazda Türkçe TTS motoru yoksa sessizce kapat
      } finally {
        setIsPlayingSample(false);
      }
    },
    [],
  );

  useEffect(() => {
    return () => {
      void MebAudio.stopPlayback().catch(() => {});
    };
  }, []);

  return {
    isPlayingSample,
    playSample,
  };
}
