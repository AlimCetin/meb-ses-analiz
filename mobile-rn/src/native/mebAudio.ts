import { NativeModules, PermissionsAndroid, Platform } from "react-native";

interface MebAudioNativeInterface {
  startRecording(): Promise<boolean>;
  stopRecording(): Promise<string | null>;
  playUrl(url: string, appKey: string | null): Promise<boolean>;
  speakOffline(text: string, rate: number): Promise<boolean>;
  stopPlayback(): Promise<boolean>;
  getStorageItem(key: string): Promise<string | null>;
  setStorageItem(key: string, value: string): Promise<boolean>;
}

function getNativeModule(): MebAudioNativeInterface {
  const mod = NativeModules.MebAudio as MebAudioNativeInterface | undefined;
  if (!mod) {
    throw new Error(
      "MebAudio native modülü bulunamadı. Uygulamayı 'npx react-native run-android' ile yeniden derleyin.",
    );
  }
  return mod;
}

export async function requestMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== "android") {
    return true;
  }
  const alreadyGranted = await PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
  );
  if (alreadyGranted) {
    return true;
  }
  const status = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    {
      title: "Mikrofon İzni",
      message:
        "Harf, hece ve kelime seslerini dinleyip doğruluk analizi yapabilmemiz için mikrofon izni gereklidir.",
      buttonPositive: "İzin Ver",
      buttonNegative: "Vazgeç",
    },
  );
  return status === PermissionsAndroid.RESULTS.GRANTED;
}

export const MebAudio = {
  startRecording: () => getNativeModule().startRecording(),
  stopRecording: () => getNativeModule().stopRecording(),
  playUrl: (url: string, appKey?: string) =>
    getNativeModule().playUrl(url, appKey?.trim() ? appKey.trim() : null),
  speakOffline: (text: string, rate = 0.78) =>
    getNativeModule().speakOffline(text, rate),
  stopPlayback: () => getNativeModule().stopPlayback(),
  getStorageItem: (key: string) => getNativeModule().getStorageItem(key),
  setStorageItem: (key: string, value: string) =>
    getNativeModule().setStorageItem(key, value),
};
