import { useCallback, useEffect, useRef, useState } from "react";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";

const MAX_RECORDING_MS = 4500;

export interface UseSoundRecorderOptions {
  onAutoStop?: (uri: string) => void;
}

export function useSoundRecorder(options?: UseSoundRecorderOptions) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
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
      await recorder.stop();
      setIsRecording(false);
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
      });
      return recorder.uri ?? null;
    } catch (err) {
      setIsRecording(false);
      setRecorderError(
        err instanceof Error ? err.message : "Kayıt durdurulurken hata oluştu.",
      );
      return null;
    }
  }, [clearTimer, recorder]);

  const startRecording = useCallback(async (): Promise<boolean> => {
    setRecorderError(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setPermissionDenied(true);
        return false;
      }
      setPermissionDenied(false);

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);

      // 1. sınıf çocukları mikrofonu açık unutmasın diye 4.5 sn sonra otomatik durdur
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
  }, [clearTimer, recorder, stopRecording]);

  useEffect(() => {
    return () => {
      clearTimer();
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
