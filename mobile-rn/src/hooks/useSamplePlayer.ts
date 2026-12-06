import { useCallback, useEffect, useRef, useState } from "react";
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as Speech from "expo-speech";
import { buildTtsUrl, type AnalysisMode, type MebLetter } from "../api/speechApi";

function buildLocalFallbackText(letter: MebLetter, target: string, mode: AnalysisMode): {
  text: string;
  rate: number;
} {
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
 * Örnek ses dinletme hook'u:
 * 1) Önce Cloudflare Worker /api/tts (Gemini Öğretmen Sesi + Edge Cache) dener.
 * 2) Çevrimdışıysa veya sunucu TTS hazır değilse cihaz içi expo-speech (tr-TR) ile anında okur.
 */
export function useSamplePlayer() {
  const [isPlayingSample, setIsPlayingSample] = useState(false);
  const playerRef = useRef<AudioPlayer | null>(null);

  const releasePlayer = useCallback(() => {
    if (playerRef.current) {
      try {
        playerRef.current.pause();
        playerRef.current.release();
      } catch {
        // Zaten serbest bırakılmış olabilir
      }
      playerRef.current = null;
    }
  }, []);

  const speakWithDevice = useCallback((text: string, rate: number) => {
    Speech.stop();
    Speech.speak(text, {
      language: "tr-TR",
      rate,
      pitch: 1.05,
      onDone: () => setIsPlayingSample(false),
      onStopped: () => setIsPlayingSample(false),
      onError: () => setIsPlayingSample(false),
    });
  }, []);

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
      releasePlayer();
      Speech.stop();

      const localFallback = buildLocalFallbackText(letter, target, mode);

      if (!geminiConfigured) {
        speakWithDevice(localFallback.text, localFallback.rate);
        return;
      }

      try {
        const ttsUrl = buildTtsUrl(apiBaseUrl, target, mode);
        const headers: Record<string, string> = {};
        if (appApiKey && appApiKey.trim()) {
          headers["X-App-Key"] = appApiKey.trim();
        }

        // Edge cache destekli /api/tts ses döndürüyor mu kontrol et
        const probe = await fetch(ttsUrl, { method: "GET", headers });
        const contentType = probe.headers.get("Content-Type") || "";

        if (probe.ok && contentType.startsWith("audio/")) {
          await setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
          });
          const player = createAudioPlayer(
            headers["X-App-Key"] ? { uri: ttsUrl, headers } : ttsUrl,
          );
          playerRef.current = player;
          player.play();
          setTimeout(() => setIsPlayingSample(false), 2400);
          return;
        }

        const fallbackPayload = (await probe.json().catch(() => null)) as {
          fallbackText?: string;
          speechRate?: number;
        } | null;
        speakWithDevice(
          fallbackPayload?.fallbackText || localFallback.text,
          fallbackPayload?.speechRate || localFallback.rate,
        );
      } catch {
        speakWithDevice(localFallback.text, localFallback.rate);
      }
    },
    [releasePlayer, speakWithDevice],
  );

  useEffect(() => {
    return () => {
      releasePlayer();
      Speech.stop();
    };
  }, [releasePlayer]);

  return {
    isPlayingSample,
    playSample,
  };
}
