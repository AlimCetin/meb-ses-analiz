import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  analyzeAudioRecording,
  fetchCurriculum,
  fetchHealth,
  fetchStudentProgress,
  resetStudentProgressApi,
  type AnalysisMode,
  type AnalysisResult,
  type MebGroup,
  type MebLetter,
  type StudentProgress,
} from "./src/api/speechApi";
import { DEFAULT_API_URL, DEFAULT_APP_API_KEY } from "./src/config";
import { DEFAULT_MEB_GROUPS } from "./src/data/mebCurriculum";
import { useSamplePlayer } from "./src/hooks/useSamplePlayer";
import { useSoundRecorder } from "./src/hooks/useSoundRecorder";
import { MebAudio } from "./src/native/mebAudio";

const STUDENT_ID_KEY = "meb_student_id";
const API_URL_KEY = "meb_api_url";

function generateAnonymousStudentId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `rn_${Date.now().toString(36)}_${rand}`;
}

function MainScreen() {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [showSettings, setShowSettings] = useState(false);
  const [serverBadge, setServerBadge] = useState("Sunucu kontrol ediliyor...");
  const [geminiConfigured, setGeminiConfigured] = useState(false);

  const [studentId, setStudentId] = useState<string | null>(null);
  const [progress, setProgress] = useState<StudentProgress | null>(null);

  const [groups, setGroups] = useState<MebGroup[]>(DEFAULT_MEB_GROUPS);
  const [selectedGroupIndex, setSelectedGroupIndex] = useState(0);
  const [selectedLetterId, setSelectedLetterId] = useState("a");
  const [mode, setMode] = useState<AnalysisMode>("letter");
  const [selectedSubTarget, setSelectedSubTarget] = useState<string>("a");

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTeacherNote, setShowTeacherNote] = useState(false);

  const { isPlayingSample, playSample } = useSamplePlayer();

  // Cihaza özel anonim öğrenci kimliği ve kayıtlı Worker URL'sini yükle
  useEffect(() => {
    async function bootstrapStorage() {
      try {
        const [savedStudentId, savedUrl] = await Promise.all([
          MebAudio.getStorageItem(STUDENT_ID_KEY),
          MebAudio.getStorageItem(API_URL_KEY),
        ]);
        if (savedUrl && savedUrl.trim().startsWith("http")) {
          setApiUrl(savedUrl.trim());
        }
        if (savedStudentId) {
          setStudentId(savedStudentId);
        } else {
          const fresh = generateAnonymousStudentId();
          await MebAudio.setStorageItem(STUDENT_ID_KEY, fresh);
          setStudentId(fresh);
        }
      } catch {
        setStudentId(generateAnonymousStudentId());
      }
    }
    void bootstrapStorage();
  }, []);

  const currentGroup = groups[selectedGroupIndex] ?? groups[0];
  const currentLetter: MebLetter = useMemo(() => {
    return (
      currentGroup.letters.find((l) => l.id === selectedLetterId) ??
      currentGroup.letters[0]
    );
  }, [currentGroup, selectedLetterId]);

  const activeTarget = useMemo(() => {
    if (mode === "letter") return currentLetter.id;
    const list =
      mode === "syllable"
        ? currentLetter.sampleSyllables
        : currentLetter.sampleWords;
    return list.includes(selectedSubTarget)
      ? selectedSubTarget
      : (list[0] ?? currentLetter.id);
  }, [currentLetter, mode, selectedSubTarget]);

  const refreshProgress = useCallback(
    async (url: string, sid: string | null) => {
      if (!sid) return;
      try {
        const data = await fetchStudentProgress(url, sid, DEFAULT_APP_API_KEY);
        setProgress(data);
      } catch {
        // Çevrimdışıysa sessizce geç
      }
    },
    [],
  );

  const syncWithServer = useCallback(
    async (url: string, sid: string | null) => {
      try {
        const [health, remoteGroups] = await Promise.all([
          fetchHealth(url),
          fetchCurriculum(url),
        ]);
        if (remoteGroups.length > 0) {
          setGroups(remoteGroups);
        }
        setGeminiConfigured(Boolean(health.geminiConfigured));
        setServerBadge(
          health.geminiConfigured
            ? "Hazır: Gemini + Whisper + D1"
            : "Hazır: Whisper + D1 (Gemini Key Yok)",
        );
        await refreshProgress(url, sid);
      } catch {
        setGeminiConfigured(false);
        setServerBadge("Sunucuya ulaşılamadı (Ayarları kontrol edin)");
      }
    },
    [refreshProgress],
  );

  useEffect(() => {
    void syncWithServer(apiUrl, studentId);
  }, [apiUrl, studentId, syncWithServer]);

  const submitRecording = useCallback(
    async (audioUri: string) => {
      setIsAnalyzing(true);
      setErrorMsg(null);
      try {
        const analysis = await analyzeAudioRecording({
          apiBaseUrl: apiUrl,
          appApiKey: DEFAULT_APP_API_KEY,
          studentId: studentId ?? undefined,
          audioUri,
          target: activeTarget,
          mode,
          engine: "auto",
        });
        setResult(analysis);
        if (analysis.savedToProgress) {
          await refreshProgress(apiUrl, studentId);
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Ses gönderilirken bağlantı hatası oluştu.",
        );
      } finally {
        setIsAnalyzing(false);
      }
    },
    [activeTarget, apiUrl, mode, refreshProgress, studentId],
  );

  const {
    isRecording,
    permissionDenied,
    recorderError,
    startRecording,
    stopRecording,
  } = useSoundRecorder({
    onAutoStop: (uri) => {
      void submitRecording(uri);
    },
  });

  const handleMicPress = async () => {
    if (isAnalyzing) return;
    if (!isRecording) {
      setResult(null);
      setErrorMsg(null);
      await startRecording();
    } else {
      const uri = await stopRecording();
      if (uri) {
        await submitRecording(uri);
      }
    }
  };

  const handleListenSample = () => {
    if (isRecording || isAnalyzing) return;
    void playSample({
      apiBaseUrl: apiUrl,
      appApiKey: DEFAULT_APP_API_KEY,
      geminiConfigured,
      letter: currentLetter,
      target: activeTarget,
      mode,
    });
  };

  const handleSaveApiUrl = async () => {
    const trimmed = apiUrl.trim();
    if (trimmed) {
      await MebAudio.setStorageItem(API_URL_KEY, trimmed).catch(() => {});
      await syncWithServer(trimmed, studentId);
    }
  };

  const handleResetProgress = () => {
    if (!studentId) return;
    Alert.alert(
      "İlerlemeyi Sıfırla",
      "Tüm yıldızlar ve tamamlanan harf kayıtları silinsin mi?",
      [
        { text: "Vazgeç", style: "cancel" },
        {
          text: "Sıfırla",
          style: "destructive",
          onPress: async () => {
            try {
              await resetStudentProgressApi(apiUrl, studentId, DEFAULT_APP_API_KEY);
              await refreshProgress(apiUrl, studentId);
            } catch {
              setErrorMsg("İlerleme sıfırlanırken hata oluştu.");
            }
          },
        },
      ],
    );
  };

  const handleSelectGroup = (idx: number) => {
    setSelectedGroupIndex(idx);
    const first = groups[idx]?.letters[0];
    if (first) {
      setSelectedLetterId(first.id);
      setSelectedSubTarget(first.sampleSyllables[0] ?? first.id);
    }
    setResult(null);
  };

  const handleSelectLetter = (letter: MebLetter) => {
    setSelectedLetterId(letter.id);
    const nextList =
      mode === "syllable" ? letter.sampleSyllables : letter.sampleWords;
    setSelectedSubTarget(nextList[0] ?? letter.id);
    setResult(null);
  };

  const handleSelectMode = (nextMode: AnalysisMode) => {
    setMode(nextMode);
    if (nextMode === "syllable") {
      setSelectedSubTarget(currentLetter.sampleSyllables[0] ?? currentLetter.id);
    } else if (nextMode === "word") {
      setSelectedSubTarget(currentLetter.sampleWords[0] ?? currentLetter.id);
    } else {
      setSelectedSubTarget(currentLetter.id);
    }
    setResult(null);
  };

  const subList =
    mode === "syllable"
      ? currentLetter.sampleSyllables
      : mode === "word"
        ? currentLetter.sampleWords
        : [];

  const masteredCount = progress?.masteredLetters ?? 0;
  const totalLettersCount = progress?.totalLetters ?? 29;
  const overallPercent = Math.round(
    (masteredCount / Math.max(1, totalLettersCount)) * 100,
  );

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Text style={styles.title}>MEB 1. Sınıf Ses Pratiği</Text>
            <Text style={styles.subtitle}>{serverBadge}</Text>
          </View>
          <Pressable
            style={styles.settingsBtn}
            onPress={() => setShowSettings((prev) => !prev)}
          >
            <Text style={styles.settingsBtnText}>Ayar</Text>
          </Pressable>
        </View>

        {/* Öğrenci İlerleme Özeti (Cloudflare D1) */}
        <View style={styles.progressCard}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressTitle}>
              Harfler: {masteredCount} / {totalLettersCount}
            </Text>
            <Text style={styles.progressStars}>
              ★ {progress?.totalStars ?? 0} Yıldız
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${overallPercent}%`, backgroundColor: "#16a34a" },
              ]}
            />
          </View>
        </View>

        {showSettings && (
          <View style={styles.card}>
            <Text style={styles.label}>Cloudflare Worker Adresi</Text>
            <TextInput
              style={styles.input}
              value={apiUrl}
              onChangeText={setApiUrl}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="https://meb-ses-analiz.alim-cetin37.workers.dev"
            />
            <View style={styles.settingsActions}>
              <Pressable
                style={[styles.smallPrimaryBtn, styles.flexOne]}
                onPress={() => void handleSaveApiUrl()}
              >
                <Text style={styles.smallPrimaryBtnText}>Kaydet ve Test Et</Text>
              </Pressable>
              <Pressable
                style={styles.smallDangerBtn}
                onPress={handleResetProgress}
              >
                <Text style={styles.smallDangerBtnText}>İlerlemeyi Sıfırla</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* MEB 5 Grup Seçici */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.groupRow}
        >
          {groups.map((g, idx) => {
            const active = idx === selectedGroupIndex;
            const summary = progress?.groupSummaries?.[idx];
            const suffix = summary
              ? ` (${summary.completedLetters}/${summary.totalLetters})`
              : "";
            return (
              <Pressable
                key={g.group}
                style={[styles.groupPill, active && styles.groupPillActive]}
                onPress={() => handleSelectGroup(idx)}
              >
                <Text
                  style={[
                    styles.groupPillText,
                    active && styles.groupPillTextActive,
                  ]}
                >
                  {g.group}. {g.code}
                  {suffix}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Harf Kartları (Yıldız Rozetli) */}
        <View style={styles.letterGrid}>
          {currentGroup.letters.map((letter) => {
            const active = letter.id === currentLetter.id;
            const mastery = progress?.letterMastery?.[letter.id];
            const earnedStars = mastery?.bestStars ?? 0;
            const mastered = Boolean(
              mastery && (mastery.bestScore >= 75 || earnedStars >= 2),
            );
            return (
              <Pressable
                key={letter.id}
                style={[
                  styles.letterTile,
                  mastered && styles.letterTileMastered,
                  active && styles.letterTileActive,
                ]}
                onPress={() => handleSelectLetter(letter)}
              >
                <Text
                  style={[
                    styles.letterUpper,
                    active && styles.letterUpperActive,
                  ]}
                >
                  {letter.upper}
                </Text>
                <Text style={styles.letterLower}>{letter.id}</Text>
                <Text style={styles.tileStars}>
                  {"★".repeat(earnedStars)}
                  {"☆".repeat(3 - earnedStars)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Mod Seçici */}
        <View style={styles.modeRow}>
          {(
            [
              { id: "letter", label: "Tekil Ses" },
              { id: "syllable", label: "Hece" },
              { id: "word", label: "Kelime" },
            ] as const
          ).map((item) => {
            const active = mode === item.id;
            return (
              <Pressable
                key={item.id}
                style={[styles.modeBtn, active && styles.modeBtnActive]}
                onPress={() => handleSelectMode(item.id)}
              >
                <Text
                  style={[
                    styles.modeBtnText,
                    active && styles.modeBtnTextActive,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Hece veya Kelime Seçenekleri */}
        {subList.length > 0 && (
          <View style={styles.chipRow}>
            {subList.map((item) => {
              const active = item === activeTarget;
              return (
                <Pressable
                  key={item}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => {
                    setSelectedSubTarget(item);
                    setResult(null);
                  }}
                >
                  <Text
                    style={[styles.chipText, active && styles.chipTextActive]}
                  >
                    {item}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Hedef Gösterge Kutusu */}
        <View style={styles.targetCard}>
          <Text style={styles.targetCaption}>
            {mode === "letter"
              ? `Hedef Ses: ${currentLetter.ipa} (${currentLetter.soundCue})`
              : mode === "syllable"
                ? "Hedef Heceyi Oku"
                : "Hedef Kelimeyi Oku"}
          </Text>
          <Text style={styles.targetBig}>
            {mode === "letter"
              ? `${currentLetter.upper}  ${currentLetter.id}`
              : activeTarget}
          </Text>
          <Text style={styles.tipText}>
            {mode === "letter"
              ? currentLetter.articulationTip
              : "Önce sesi dinle, sonra net ve acele etmeden söyle."}
          </Text>
        </View>

        {/* Örnek Ses Dinle (TTS) + Mikrofon Butonları */}
        <View style={styles.actionRow}>
          <Pressable
            style={[
              styles.ttsButton,
              (isPlayingSample || isRecording || isAnalyzing) &&
                styles.micButtonDisabled,
            ]}
            onPress={handleListenSample}
            disabled={isRecording || isAnalyzing}
          >
            <Text style={styles.ttsButtonText}>
              {isPlayingSample ? "Çalınıyor..." : "Sesi Dinle"}
            </Text>
          </Pressable>

          <Pressable
            style={[
              styles.micButton,
              styles.flexTwo,
              isRecording && styles.micButtonRecording,
              isAnalyzing && styles.micButtonDisabled,
            ]}
            onPress={() => void handleMicPress()}
            disabled={isAnalyzing}
          >
            {isAnalyzing ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.micButtonText}>
                {isRecording ? "Durdur" : "Bas ve Söyle"}
              </Text>
            )}
          </Pressable>
        </View>

        {permissionDenied && (
          <Text style={styles.errorText}>
            Mikrofon izni verilmedi. Lütfen telefon ayarlarından mikrofon iznini
            açın.
          </Text>
        )}
        {(recorderError || errorMsg) && (
          <Text style={styles.errorText}>{recorderError || errorMsg}</Text>
        )}

        {/* Analiz Sonuç Kartı */}
        {result && (
          <View style={styles.resultCard}>
            <Text style={styles.starsText}>
              {"★".repeat(result.stars)}
              {"☆".repeat(3 - result.stars)}
            </Text>
            <Text style={styles.childFeedback}>{result.feedbackChild}</Text>

            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${result.score}%`,
                    backgroundColor:
                      result.score >= 75
                        ? "#16a34a"
                        : result.score >= 45
                          ? "#d97706"
                          : "#dc2626",
                  },
                ]}
              />
            </View>
            <Text style={styles.scoreText}>
              Doğruluk: %{result.score}{" "}
              {result.isCorrect ? "• Başarılı!" : "• Tekrar Deneyelim"}
            </Text>

            {result.usedLetterNameInsteadOfSound && (
              <View style={styles.warningBox}>
                <Text style={styles.warningText}>
                  Harfin adını değil, sadece sesini çıkarmalıyız!
                </Text>
              </View>
            )}

            <Pressable
              style={styles.teacherToggle}
              onPress={() => setShowTeacherNote((prev) => !prev)}
            >
              <Text style={styles.teacherToggleText}>
                {showTeacherNote
                  ? "Öğretmen / Veli Detayını Gizle"
                  : "Öğretmen / Veli Detayını Göster"}
              </Text>
            </Pressable>

            {showTeacherNote && (
              <View style={styles.teacherBox}>
                <Text style={styles.teacherText}>{result.feedbackTeacher}</Text>
                <Text style={styles.metaText}>
                  Duyulan: {result.heard || "—"} | Motor: {result.engine} |{" "}
                  {result.latencyMs} ms
                </Text>
                {result.warnings?.map((w, idx) => (
                  <Text key={idx} style={styles.metaWarn}>
                    Not: {w}
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainScreen />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f4f7fb" },
  container: { padding: 18, paddingBottom: 40 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  headerLeft: { flex: 1, paddingRight: 10 },
  title: { fontSize: 20, fontWeight: "800", color: "#0f172a" },
  subtitle: { fontSize: 12, color: "#475569", marginTop: 2 },
  settingsBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  settingsBtnText: { fontWeight: "700", color: "#1e293b", fontSize: 13 },
  progressCard: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  progressTitle: { fontSize: 13, fontWeight: "800", color: "#0f172a" },
  progressStars: { fontSize: 13, fontWeight: "800", color: "#d97706" },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  label: { fontSize: 13, fontWeight: "700", color: "#334155", marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    backgroundColor: "#f8fafc",
    color: "#0f172a",
  },
  settingsActions: { flexDirection: "row", gap: 8, marginTop: 10 },
  flexOne: { flex: 1 },
  flexTwo: { flex: 1.45 },
  smallPrimaryBtn: {
    backgroundColor: "#2563eb",
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  smallPrimaryBtnText: { color: "#ffffff", fontWeight: "700", fontSize: 13 },
  smallDangerBtn: {
    backgroundColor: "#fef2f2",
    borderWidth: 1,
    borderColor: "#fecaca",
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  smallDangerBtnText: { color: "#dc2626", fontWeight: "700", fontSize: 13 },
  groupRow: { gap: 8, paddingBottom: 12 },
  groupPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  groupPillActive: { backgroundColor: "#2563eb", borderColor: "#2563eb" },
  groupPillText: { fontWeight: "700", color: "#334155", fontSize: 13 },
  groupPillTextActive: { color: "#ffffff" },
  letterGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 14,
  },
  letterTile: {
    width: "30.5%",
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: "#ffffff",
    borderWidth: 2,
    borderColor: "#e2e8f0",
    alignItems: "center",
  },
  letterTileMastered: {
    backgroundColor: "#f0fdf4",
    borderColor: "#86efac",
  },
  letterTileActive: {
    backgroundColor: "#eff6ff",
    borderColor: "#2563eb",
  },
  letterUpper: { fontSize: 26, fontWeight: "900", color: "#0f172a" },
  letterUpperActive: { color: "#1d4ed8" },
  letterLower: { fontSize: 13, fontWeight: "600", color: "#64748b" },
  tileStars: { fontSize: 11, color: "#f59e0b", marginTop: 3, letterSpacing: 1 },
  modeRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  modeBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    alignItems: "center",
  },
  modeBtnActive: { backgroundColor: "#0f172a", borderColor: "#0f172a" },
  modeBtnText: { fontWeight: "700", color: "#334155", fontSize: 14 },
  modeBtnTextActive: { color: "#ffffff" },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#ffffff",
    borderWidth: 1.5,
    borderColor: "#cbd5e1",
  },
  chipActive: { backgroundColor: "#fef3c7", borderColor: "#f59e0b" },
  chipText: { fontWeight: "800", fontSize: 16, color: "#334155" },
  chipTextActive: { color: "#92400e" },
  targetCard: {
    backgroundColor: "#ffffff",
    borderRadius: 20,
    padding: 18,
    alignItems: "center",
    borderWidth: 2,
    borderColor: "#dbeafe",
    marginBottom: 14,
  },
  targetCaption: { fontSize: 13, fontWeight: "700", color: "#3b82f6" },
  targetBig: {
    fontSize: 48,
    fontWeight: "900",
    color: "#0f172a",
    marginVertical: 6,
    letterSpacing: 2,
  },
  tipText: {
    fontSize: 14,
    color: "#475569",
    textAlign: "center",
    lineHeight: 20,
  },
  actionRow: { flexDirection: "row", gap: 10 },
  ttsButton: {
    flex: 1,
    backgroundColor: "#0d9488",
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  ttsButtonText: { color: "#ffffff", fontSize: 16, fontWeight: "800" },
  micButton: {
    backgroundColor: "#2563eb",
    paddingVertical: 18,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1d4ed8",
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  micButtonRecording: { backgroundColor: "#dc2626" },
  micButtonDisabled: { opacity: 0.65 },
  micButtonText: { color: "#ffffff", fontSize: 17, fontWeight: "800" },
  errorText: {
    marginTop: 10,
    color: "#dc2626",
    fontSize: 13,
    fontWeight: "600",
    textAlign: "center",
  },
  resultCard: {
    marginTop: 16,
    backgroundColor: "#ffffff",
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  starsText: {
    fontSize: 34,
    color: "#f59e0b",
    textAlign: "center",
    letterSpacing: 6,
    marginBottom: 6,
  },
  childFeedback: {
    fontSize: 17,
    fontWeight: "800",
    color: "#0f172a",
    textAlign: "center",
    marginBottom: 12,
  },
  progressTrack: {
    height: 10,
    backgroundColor: "#e2e8f0",
    borderRadius: 999,
    overflow: "hidden",
  },
  progressFill: { height: "100%", borderRadius: 999 },
  scoreText: {
    marginTop: 8,
    fontWeight: "700",
    fontSize: 14,
    color: "#334155",
    textAlign: "center",
  },
  warningBox: {
    marginTop: 10,
    backgroundColor: "#fffbeb",
    borderWidth: 1,
    borderColor: "#fde68a",
    padding: 10,
    borderRadius: 10,
  },
  warningText: {
    color: "#92400e",
    fontWeight: "700",
    fontSize: 13,
    textAlign: "center",
  },
  teacherToggle: { marginTop: 12, alignItems: "center", paddingVertical: 6 },
  teacherToggleText: { color: "#2563eb", fontWeight: "700", fontSize: 13 },
  teacherBox: {
    marginTop: 8,
    backgroundColor: "#f8fafc",
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
  },
  teacherText: { fontSize: 13, color: "#334155", lineHeight: 19 },
  metaText: { fontSize: 11, color: "#64748b", marginTop: 6 },
  metaWarn: { fontSize: 11, color: "#b45309", marginTop: 4 },
});
