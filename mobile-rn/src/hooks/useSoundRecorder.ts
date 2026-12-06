import { useCallback, useEffect, useRef, useState } from "react";
import { MebAudio, requestMicrophonePermission } from "../native/mebAudio";

const MAX_RECORDING_MS = 4500;

export interface UseSoundRecorderOptions {
  onAutoStop?: (uri: string) => void;
}

/**
 * Bare React Native yerli 16 kHz mono PCM WAV kayıt hook'u.
 * Android AudioRecord (UNPROCESSED/VOICE_RECOGNITION) kullandığı için r, n, m gibi
 * yumuşak sesler gürültü filtresi tarafından silinmez.
 */
export function useSoundRecorder(options?: UseSoundRecorderOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [recorderError, setRecorderError] = useState<string | null>(null);
  const autoStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onAutoStopRef = useRef(options?.onAutoStop);
  onAutoStopRef.current = options?.onAutoStop;

  const clearTimer = useCallback(() => {
    if (autoStopTimer.current) {
      clearTimeout(autoStopTimer.current);
      autoStopTimer.current = null;
    }
  }, []);

  const stopRecording = useCallback(async (): Promise<string | null> => {
    clearTimer();
    try {
      const uri = await MebAudio.stopRecording();
      setIsRecording(false);
      return uri;
    } catch (err) {
      setIsRecording(false);
      setRecorderError(
        err instanceof Error ? err.message : "Kayıt durdurulurken hata oluştu.",
      );
      return null;
    }
  }, [clearTimer]);

  const startRecording = useCallback(async (): Promise<boolean> => {
    setRecorderError(null);
    try {
      const granted = await requestMicrophonePermission();
      if (!granted) {
        setPermissionDenied(true);
        return false;
      }
      setPermissionDenied(false);

      await MebAudio.startRecording();
      setIsRecording(true);

      // 1. sınıf çocukları kaydı açık unutmasın diye 4.5 sn sonra otomatik durdur
      clearTimer();
      autoStopTimer.current = setTimeout(async () => {
        const uri = await stopRecording();
        if (uri && onAutoStopRef.current) {
          onAutoStopRef.current(uri);
        }
      }, MAX_RECORDING_MS);

      return true;
    } catch (err) {
      setIsRecording(false);
      setRecorderError(
        err instanceof Error ? err.message : "Mikrofon başlatılamadı.",
      );
      return false;
    }
  }, [clearTimer, stopRecording]);

  useEffect(() => {
    return () => {
      clearTimer();
      void MebAudio.stopRecording().catch(() => {});
    };
  }, [clearTimer]);

  return {
    isRecording,
    permissionDenied,
    recorderError,
    startRecording,
    stopRecording,
  };
}
