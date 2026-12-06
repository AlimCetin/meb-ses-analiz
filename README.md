# MEB 1. Sınıf Ses Analizi (Bare React Native + Cloudflare Workers + D1 + TTS)

Yeni MEB müfredatına (**Türkiye Yüzyılı Maarif Modeli — 1. Sınıf İlk Okuma Yazma: A-N-E-T-İ-L...**) uygun, 1. sınıf çocuklarının çıkardığı **tekil harf seslerini**, **heceleri** ve **kelimeleri** analiz eden, **örnek ses dinleten (TTS)**, **Cloudflare D1 ile öğrenci ilerlemesini kaydeden** ve **GitHub Actions üzerinden doğrudan Gradle ile Bare React Native Android APK üreten** uçtan uca proje.

* **Canlı Cloudflare Worker Adresi:** `https://meb-ses-analiz.alim-cetin37.workers.dev` *(Tarayıcıdan açıp mikrofonla doğrudan test edebilirsiniz)*
* **Cloudflare D1 Veritabanı:** `meb-ses-analiz-db` (Bölge: `EEUR` — Doğu Avrupa)

---

## Mimari: 0 TL + En Gelişmiş Hibrit Akış

| Bileşen | Teknoloji / Motor | Görevi | Ücretsiz Kota |
| :--- | :--- | :--- | :--- |
| **0. Sessizlik Kontrolü** | Worker Lokal PCM WAV Analizi | Boş/çok sessiz kayıtları yapay zekâ kotası harcamadan yakalar | Sınırsız |
| **1. Tekil Harf Sesi** (`a, n, e, t, i, l...`) | **Google AI Studio — Gemini Flash Audio** | Sesi doğrudan akustik olarak dinler; *"harfin adını (`ne`) mı söyledi, saf sesini (`nnn`) mi çıkardı?"* ayrımını yapar, 0–100 skor + 0–3 yıldız + çocuk/öğretmen geri bildirimi üretir | Ücretsiz katman (kredi kartı gerekmez) |
| **2. Hece & Kelime** (`an, na, anne, at...`) | **Cloudflare Workers AI (`@cf/openai/whisper-large-v3-turbo`)** | Hızlı ve yüksek doğruluklu Türkçe transkripsiyon + çocuk sesi uzatma toleranslı skorlama; belirsiz durumda otomatik **Gemini Audio** doğrulaması | Günde **10.000 Neuron** (~214 dk / günde ~6.400 adet 2 sn deneme) |
| **3. Örnek Ses Dinletme (TTS)** | **Gemini Flash TTS + Cloudflare Edge Cache** *(yedek: `expo-speech` / Tarayıcı Türkçe TTS)* | 1. sınıf öğretmen tonunda saf harf/hece sesi üretir, 7 gün Edge önbellekte tutar; çevrimdışında cihaz içi Türkçe TTS devreye girer | Edge Cache ile tekrarlarda 0 maliyet |
| **4. Öğrenci İlerleme Kaydı** | **Cloudflare D1** | Anonim `studentId` ile her harf/hece/kelime için en iyi skor, kazanılan yıldızlar ve 5 MEB grup ilerleme yüzdesi (ses kaydı saklanmaz) | Günde 5 milyon okuma / 100 bin yazma |
| **5. Otomatik Android APK** | **GitHub Actions** (`.github/workflows/build-android-apk.yml`) | `mobile-rn/` değiştiğinde veya elle tetiklendiğinde **Bare React Native + Gradle** ile doğrudan telefona kurulabilen `.apk` dosyası üretir (Expo bağımlılığı yoktur) | GitHub Actions ücretsiz dakika |

---

## Proje Yapısı

```text
meb-ses-analiz/
├── .github/workflows/
│   ├── build-android-apk.yml   # GitHub Actions üzerinde otomatik Android APK derleyici
│   └── worker-ci.yml           # Worker TypeScript & workerd test otomasyonu
├── worker/                     # Cloudflare Workers Backend (TypeScript + Wrangler + Vitest)
│   ├── wrangler.jsonc          # Workers AI + D1 binding, observability (logs+traces), vars
│   ├── migrations/0001_init.sql# Cloudflare D1 tablo ve indeks şeması
│   ├── src/
│   │   ├── index.ts            # Router, CORS, auth, JSON loglama, /api/analyze, /api/progress, /api/tts
│   │   ├── curriculum.ts       # Yeni MEB 5 Grup (ANETİL, OKURIM, ÜSÖYDZ, ÇBGCŞ, PHVĞFJ) - 29 harf
│   │   ├── analyze.ts          # Hibrit ses analiz orkestratörü
│   │   ├── gemini.ts           # Gemini Flash Audio akustik değerlendirici (JSON schema)
│   │   ├── whisper.ts          # Workers AI Whisper + Türkçe normalizasyon ve skorlama
│   │   ├── tts.ts              # Gemini Flash TTS + PCM->WAV dönüştürücü + cihaz TTS yedeği
│   │   ├── progress.ts         # Cloudflare D1 öğrenci ilerleme kaydı ve grup özetleri
│   │   ├── audio.ts            # Format doğrulama, 2 MB üst sınır, PCM WAV sessizlik kontrolü
│   │   ├── security.ts         # Web Crypto SHA-256 + timingSafeEqual anahtar doğrulama
│   │   └── demoPage.ts         # Tarayıcıdan mikrofonla canlı test arayüzü (GET /)
│   └── test/
│       └── worker.spec.ts      # @cloudflare/vitest-plugin (workerd) testleri (15 test)
└── mobile-rn/                  # Bare React Native CLI (0.88.1 — Expo'suz) Mobil Uygulama
    ├── android/                # Native Android Gradle + Kotlin MebAudioModule (16kHz PCM WAV + MediaPlayer + TTS tr-TR)
    ├── ios/                    # Native iOS Xcode + Swift MebAudioModule (AVAudioRecorder + AVPlayer + AVSpeechSynthesizer)
    ├── App.tsx                 # Çocuk dostu MEB 5 Grup harf/hece/kelime, TTS, yıldızlı D1 ilerleme ekranı
    └── src/
        ├── config.ts           # Varsayılan canlı Cloudflare Worker adresi
        ├── native/mebAudio.ts  # Native MebAudio köprüsü ve Android mikrofon izni
        ├── api/speechApi.ts    # Worker REST & multipart WAV istemcisi
        ├── hooks/useSoundRecorder.ts # Yerli 16kHz WAV kayıt hook'u (4.5 sn otomatik durdurma)
        ├── hooks/useSamplePlayer.ts  # Gemini TTS + çevrimdışı Android/iOS Türkçe TTS oynatıcı
        └── data/mebCurriculum.ts     # Çevrimdışı başlangıç MEB müfredat verisi
```

---

## 1. Adım: Ücretsiz Gemini API Anahtarını Cloudflare'e Ekleyin

Tekil harf sesleri (`/nnn/`, `/lll/`, `/t/`) ve öğretmen tonlu TTS için [Google AI Studio](https://aistudio.google.com/apikey) üzerinden ücretsiz bir API anahtarı alın (kredi kartı gerekmez), ardından Worker’a ekleyin:

* **Cloudflare Dashboard üzerinden (en kolay):**  
  `Workers & Pages` → `meb-ses-analiz` → `Settings` → `Variables and Secrets` → **Add** → `Secret` → Ad: `GEMINI_API_KEY`, Değer: *(anahtarınız)*.
* **Komut satırından:**
  ```powershell
  cd worker
  npx wrangler login
  npx wrangler secret put GEMINI_API_KEY
  ```

> Not: `GEMINI_API_KEY` eklenmeden de Worker canlı olarak çalışır; hece/kelime analizi **Cloudflare Workers AI Whisper** ile, ses dinletme ise **cihaz içi Türkçe TTS** ile otomatik devam eder.

---

## 2. Adım: GitHub Üzerinden Otomatik Android APK Alma

Proje GitHub’a gönderildiğinde `.github/workflows/build-android-apk.yml` otomatik olarak çalışır (veya **Actions → Build Android APK → Run workflow** ile elle başlatabilirsiniz):

1. GitHub deponuzda **Actions** sekmesini açın.
2. **Build Android APK** akışının tamamlanmasını bekleyin (~8–12 dk).
3. Sayfanın altındaki **Artifacts** bölümünden **`meb-ses-analiz-android-apk`** dosyasını indirin, zip içindeki `.apk` dosyasını Android telefona doğrudan kurun.
4. *(İsteğe bağlı)* Farklı bir Worker adresi bağlamak isterseniz GitHub Repo **Settings → Secrets and variables → Actions → Variables** içine `EXPO_PUBLIC_API_URL` ekleyebilirsiniz (varsayılan: `https://meb-ses-analiz.alim-cetin37.workers.dev`).

---

## 3. Adım: Yerel Geliştirme ve Test

### Backend (`worker/`)
```powershell
cd worker
Copy-Item .dev.vars.example .dev.vars   # GEMINI_API_KEY değerini yazın
npm install
npm run typecheck
npm test
npm run dev                             # http://localhost:8787
```

### Mobil (`mobile-rn/` — Bare React Native CLI)
```powershell
cd mobile-rn
npm install
npm run typecheck
npm run android   # Android emülatör veya USB bağlı telefonda çalıştırır
```

---

## API Özeti

| Uç Nokta | Yöntem | Açıklama |
| :--- | :--- | :--- |
| `/` | `GET` | Tarayıcı üzerinden mikrofon, TTS ve D1 ilerleme test arayüzü |
| `/api/health` | `GET` | Servis durumu, aktif modeller, `geminiConfigured` ve `d1Enabled` bilgisi |
| `/api/curriculum` | `GET` | Yeni MEB 5 harf grubu ve 29 harfin fonetik kuralları (`?group=1..5` destekli) |
| `/api/analyze` | `POST` | `multipart/form-data` (`audio`, `target`, `mode`, `engine`, opsiyonel `studentId`) ile ses analizi ve D1 kayıt |
| `/api/tts` | `GET` | `?target=n&mode=letter` için WAV öğretmen sesi (Cloudflare Edge Cache); anahtar yoksa cihaz TTS yedeği |
| `/api/progress` | `GET` / `DELETE` | `?studentId=...` için D1 öğrenci ilerlemesini getirir veya sıfırlar |

---

## KVKK / Çocuk Verisi Gizlilik Notu

* Worker **ses kayıtlarını hiçbir yerde saklamaz**; ses bellekte anlık işlenip hemen atılır.
* Cloudflare D1’de yalnızca anonim cihaz kimliği (`studentId`) ve harf/hece skor özetleri tutulur.
* Google AI Studio’nun *ücretsiz* katmanı prototip ve test için idealdir; uygulamayı gerçek öğrencilerle kamuya/mağazalara açarken KVKK gereği ücretli (veri eğitimi kapalı) API katmanına veya cihaz içi çevrimdışı ONNX/Sherpa-ONNX modeline geçmeniz önerilir.
