/**
 * Tarayıcı üzerinden anında mikrofonla test edilebilen yerleşik 1. Sınıf MEB Ses Analizi arayüzü.
 * Özellikler: 5 MEB Grubu (ANETİL...), Örnek Ses Dinletme (TTS), Cloudflare D1 İlerleme Takibi.
 */
export function renderDemoHtml(): string {
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MEB 1. Sınıf Ses Analizi — Canlı Test</title>
  <style>
    :root {
      --bg: #f4f7fb;
      --card: #ffffff;
      --primary: #2563eb;
      --primary-dark: #1d4ed8;
      --teal: #0d9488;
      --accent: #f59e0b;
      --ok: #16a34a;
      --warn: #d97706;
      --err: #dc2626;
      --text: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 20px;
    }
    .wrap { max-width: 860px; margin: 0 auto; }
    header {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 12px; margin-bottom: 16px;
    }
    h1 { margin: 0; font-size: 1.45rem; }
    .badge {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 6px 12px; border-radius: 999px; font-size: 0.82rem; font-weight: 600;
      background: #e0e7ff; color: #3730a3;
    }
    .card {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 16px; padding: 18px; margin-bottom: 16px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .progress-bar-row {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 10px;
    }
    .stat-pills { display: flex; flex-wrap: wrap; gap: 10px; }
    .stat-pill {
      padding: 6px 12px; border-radius: 10px; background: #f8fafc;
      border: 1px solid var(--border); font-size: 0.88rem; font-weight: 700;
    }
    .groups { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    .btn {
      border: 1px solid var(--border); background: #fff; color: var(--text);
      padding: 8px 14px; border-radius: 10px; font-weight: 600; cursor: pointer;
      transition: all 0.15s ease; font-size: 0.9rem;
    }
    .btn:hover { border-color: var(--primary); }
    .btn.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .btn.danger { color: var(--err); border-color: #fecaca; background: #fef2f2; font-size: 0.82rem; }
    .letters { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 10px; }
    .letter-btn {
      padding: 12px 8px; border-radius: 14px; border: 2px solid var(--border);
      background: #f8fafc; cursor: pointer; text-align: center; transition: all 0.15s ease;
    }
    .letter-btn.active {
      background: #eff6ff; border-color: var(--primary); transform: translateY(-2px);
      box-shadow: 0 6px 14px rgba(37, 99, 235, 0.16);
    }
    .letter-btn.mastered { border-color: #86efac; background: #f0fdf4; }
    .letter-big { font-size: 1.8rem; font-weight: 800; display: block; line-height: 1.1; }
    .letter-small { font-size: 0.88rem; color: var(--muted); font-weight: 600; display: block; }
    .letter-stars { font-size: 0.78rem; color: var(--accent); margin-top: 4px; display: block; letter-spacing: 1px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .chip {
      padding: 7px 14px; border-radius: 999px; border: 1.5px solid var(--border);
      background: #fff; cursor: pointer; font-weight: 700; font-size: 1rem;
    }
    .chip.active { background: #fef3c7; border-color: var(--accent); color: #92400e; }
    .target-box {
      text-align: center; padding: 20px; border-radius: 16px;
      background: linear-gradient(135deg, #eff6ff, #f0fdf4); border: 1px solid #dbeafe;
      margin: 14px 0;
    }
    .target-display { font-size: 3.4rem; font-weight: 900; letter-spacing: 2px; margin: 4px 0; }
    .tip { color: var(--muted); font-size: 0.95rem; margin: 6px 0 0; }
    .actions { display: grid; grid-template-columns: 1fr 1.6fr; gap: 10px; }
    @media (max-width: 560px) { .actions { grid-template-columns: 1fr; } }
    .tts-btn {
      padding: 16px 18px; border: none; border-radius: 14px;
      background: var(--teal); color: #fff; font-size: 1.02rem; font-weight: 700;
      cursor: pointer; transition: all 0.15s ease;
    }
    .tts-btn:hover { filter: brightness(0.95); }
    .tts-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .mic-btn {
      padding: 16px 24px; border: none; border-radius: 14px;
      background: var(--primary); color: #fff; font-size: 1.06rem; font-weight: 700;
      cursor: pointer; transition: all 0.15s ease;
    }
    .mic-btn:hover { background: var(--primary-dark); }
    .mic-btn.recording { background: var(--err); animation: pulse 1s infinite; }
    .mic-btn:disabled { opacity: 0.6; cursor: not-allowed; animation: none; }
    @keyframes pulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(220, 38, 38, 0.4); }
      50% { box-shadow: 0 0 0 12px rgba(220, 38, 38, 0); }
    }
    .stars { font-size: 2rem; letter-spacing: 6px; margin-bottom: 6px; color: var(--accent); }
    .bar-wrap { height: 12px; background: #e2e8f0; border-radius: 999px; overflow: hidden; margin: 10px 0; }
    .bar { height: 100%; width: 0; background: var(--ok); transition: width 0.4s ease; }
    .meta { font-size: 0.85rem; color: var(--muted); display: flex; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
    .warn-box {
      margin-top: 10px; padding: 10px 12px; border-radius: 10px;
      background: #fffbeb; border: 1px solid #fde68a; color: #92400e; font-size: 0.88rem;
    }
    .status { font-size: 0.9rem; color: var(--muted); margin-top: 10px; text-align: center; }
    .hidden { display: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>MEB 1. Sınıf Ses Analizi</h1>
      <span id="healthBadge" class="badge">Bağlanıyor...</span>
    </header>

    <div class="card">
      <div class="progress-bar-row">
        <div class="stat-pills">
          <span class="stat-pill" id="statMastered">Tamamlanan Harf: 0 / 29</span>
          <span class="stat-pill" id="statStars">Toplam Yıldız: ★ 0</span>
          <span class="stat-pill" id="statAttempts">Deneme: 0</span>
        </div>
        <button id="resetProgressBtn" class="btn danger">İlerlemeyi Sıfırla</button>
      </div>
    </div>

    <div class="card">
      <div class="groups" id="groupButtons"></div>
      <div class="letters" id="letterButtons"></div>
    </div>

    <div class="card">
      <div class="row" style="justify-content: space-between;">
        <div class="row" id="modeButtons">
          <button class="btn active" data-mode="letter">Tekil Ses</button>
          <button class="btn" data-mode="syllable">Hece</button>
          <button class="btn" data-mode="word">Kelime</button>
        </div>
        <div class="row">
          <label for="engineSelect" style="font-size:0.85rem;color:var(--muted);">Motor:</label>
          <select id="engineSelect" class="btn" style="padding:6px 10px;">
            <option value="auto">Otomatik (Hibrit)</option>
            <option value="gemini">Gemini Audio</option>
            <option value="whisper">Workers AI Whisper</option>
          </select>
        </div>
      </div>

      <div id="subTargets" class="chips hidden"></div>

      <div class="target-box">
        <div style="font-size:0.85rem;color:var(--muted);" id="targetSubtitle">Hedef Ses</div>
        <div class="target-display" id="targetDisplay">A / a</div>
        <p class="tip" id="targetTip"></p>
      </div>

      <div class="actions">
        <button id="ttsBtn" class="tts-btn">🔊 Sesi Dinle</button>
        <button id="micBtn" class="mic-btn">🎤 Mikrofona Bas ve Söyle</button>
      </div>
      <div id="statusText" class="status">Önce "Sesi Dinle" ile örneği dinleyin, sonra mikrofona basıp söyleyin.</div>
    </div>

    <div id="resultCard" class="card hidden">
      <div class="stars" id="starsDisplay"></div>
      <h2 id="childFeedback" style="margin:4px 0 8px;font-size:1.2rem;"></h2>
      <div class="bar-wrap"><div id="scoreBar" class="bar"></div></div>
      <div style="font-weight:700;" id="scoreLabel"></div>
      <p id="teacherFeedback" style="color:var(--muted);margin:8px 0 0;"></p>
      <div id="letterNameWarn" class="warn-box hidden">
        Harf adı algılandı: Yeni MEB müfredatında harfin adını ("ne, le, te") değil, saf sesini ("nnn, lll, t") çıkarmamız gerekiyor.
      </div>
      <div id="extraWarnings" class="warn-box hidden"></div>
      <div class="meta" id="metaRow"></div>
    </div>
  </div>

  <script>
    let groups = [];
    let progress = null;
    let selectedGroupIdx = 0;
    let selectedLetter = null;
    let selectedMode = "letter";
    let selectedTarget = "a";
    let mediaRecorder = null;
    let audioChunks = [];
    let isRecording = false;
    let currentAudio = null;

    const $ = (id) => document.getElementById(id);

    function getStudentId() {
      let id = localStorage.getItem("meb_student_id");
      if (!id) {
        id = "web_" + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 16) : String(Date.now()));
        localStorage.setItem("meb_student_id", id);
      }
      return id;
    }

    async function loadProgress() {
      try {
        const res = await fetch("/api/progress?studentId=" + encodeURIComponent(getStudentId()));
        if (!res.ok) return;
        progress = await res.json();
        $("statMastered").textContent = "Tamamlanan Harf: " + progress.masteredLetters + " / " + progress.totalLetters;
        $("statStars").textContent = "Toplam Yıldız: ★ " + progress.totalStars;
        $("statAttempts").textContent = "Deneme: " + progress.totalAttempts;
        renderGroups();
        renderLetters();
      } catch {}
    }

    async function init() {
      try {
        const [healthRes, currRes] = await Promise.all([
          fetch("/api/health"),
          fetch("/api/curriculum"),
        ]);
        const health = await healthRes.json();
        const curr = await currRes.json();
        groups = curr.groups || [];
        $("healthBadge").textContent = health.geminiConfigured
          ? "Hibrit Hazır (Gemini + Whisper + D1)"
          : "Whisper + D1 Hazır (Gemini Key Eklenmemiş)";
        renderGroups();
        selectGroup(0);
        await loadProgress();
      } catch {
        $("healthBadge").textContent = "Bağlantı Hatası";
      }
    }

    function renderGroups() {
      const container = $("groupButtons");
      container.innerHTML = "";
      groups.forEach((g, idx) => {
        const summary = progress && progress.groupSummaries ? progress.groupSummaries[idx] : null;
        const suffix = summary ? " (" + summary.completedLetters + "/" + summary.totalLetters + ")" : "";
        const btn = document.createElement("button");
        btn.className = "btn" + (idx === selectedGroupIdx ? " active" : "");
        btn.textContent = g.group + ". " + g.code + suffix;
        btn.onclick = () => selectGroup(idx);
        container.appendChild(btn);
      });
    }

    function renderLetters() {
      const g = groups[selectedGroupIdx];
      if (!g) return;
      const container = $("letterButtons");
      container.innerHTML = "";
      g.letters.forEach((letter) => {
        const mastery = progress && progress.letterMastery ? progress.letterMastery[letter.id] : null;
        const stars = mastery ? mastery.bestStars : 0;
        const mastered = mastery && (mastery.bestScore >= 75 || stars >= 2);
        const isActive = selectedLetter && selectedLetter.id === letter.id;

        const btn = document.createElement("button");
        btn.className = "letter-btn" + (mastered ? " mastered" : "") + (isActive ? " active" : "");
        btn.innerHTML =
          '<span class="letter-big">' + letter.upper + '</span>' +
          '<span class="letter-small">' + letter.id + '</span>' +
          '<span class="letter-stars">' + "★".repeat(stars) + "☆".repeat(3 - stars) + '</span>';
        btn.onclick = () => {
          selectedLetter = letter;
          renderLetters();
          updateTargetView();
        };
        container.appendChild(btn);
      });
    }

    function selectGroup(idx) {
      selectedGroupIdx = idx;
      const g = groups[idx];
      selectedLetter = g && g.letters ? g.letters[0] : null;
      renderGroups();
      renderLetters();
      updateTargetView();
    }

    function updateTargetView() {
      if (!selectedLetter) return;
      const sub = $("subTargets");
      sub.innerHTML = "";

      if (selectedMode === "letter") {
        sub.classList.add("hidden");
        selectedTarget = selectedLetter.id;
        $("targetSubtitle").textContent = "Hedef Tekil Ses (" + selectedLetter.ipa + " → " + selectedLetter.soundCue + ")";
        $("targetDisplay").textContent = selectedLetter.upper + "  " + selectedLetter.id;
        $("targetTip").textContent = selectedLetter.articulationTip;
      } else {
        const list = selectedMode === "syllable" ? selectedLetter.sampleSyllables : selectedLetter.sampleWords;
        sub.classList.remove("hidden");
        selectedTarget = list[0] || selectedLetter.id;
        list.forEach((item, idx) => {
          const chip = document.createElement("button");
          chip.className = "chip" + (idx === 0 ? " active" : "");
          chip.textContent = item;
          chip.onclick = () => {
            selectedTarget = item;
            sub.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
            chip.classList.add("active");
            $("targetDisplay").textContent = item;
          };
          sub.appendChild(chip);
        });
        $("targetSubtitle").textContent = selectedMode === "syllable" ? "Hedef Hece" : "Hedef Kelime";
        $("targetDisplay").textContent = selectedTarget;
        $("targetTip").textContent = "Önce örneği dinleyip ardından net ve doğal sesle oku.";
      }
    }

    document.querySelectorAll("#modeButtons .btn").forEach((btn) => {
      btn.onclick = () => {
        selectedMode = btn.dataset.mode;
        document.querySelectorAll("#modeButtons .btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        updateTargetView();
      };
    });

    function speakWithBrowserTts(text, rate) {
      if (!("speechSynthesis" in window)) {
        $("statusText").textContent = "Tarayıcı sesli okuma desteklemiyor.";
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "tr-TR";
      utter.rate = rate || 0.78;
      window.speechSynthesis.speak(utter);
    }

    $("ttsBtn").onclick = async () => {
      $("ttsBtn").disabled = true;
      $("statusText").textContent = "Örnek ses hazırlanıyor...";
      try {
        if (currentAudio) {
          currentAudio.pause();
          currentAudio = null;
        }
        const ttsUrl = "/api/tts?target=" + encodeURIComponent(selectedTarget) + "&mode=" + encodeURIComponent(selectedMode);
        const res = await fetch(ttsUrl);
        const contentType = res.headers.get("Content-Type") || "";
        if (res.ok && contentType.startsWith("audio/")) {
          const blob = await res.blob();
          const objUrl = URL.createObjectURL(blob);
          currentAudio = new Audio(objUrl);
          currentAudio.onended = () => URL.revokeObjectURL(objUrl);
          await currentAudio.play();
          $("statusText").textContent = "Örnek ses çalınıyor (Gemini Öğretmen Sesi).";
        } else {
          const fallback = await res.json().catch(() => ({}));
          speakWithBrowserTts(fallback.fallbackText || selectedTarget, fallback.speechRate || 0.78);
          $("statusText").textContent = "Örnek ses çalınıyor (Tarayıcı Türkçe TTS).";
        }
      } catch {
        speakWithBrowserTts(selectedTarget, 0.78);
        $("statusText").textContent = "Örnek ses çalınıyor (Tarayıcı Türkçe TTS).";
      } finally {
        $("ttsBtn").disabled = false;
      }
    };

    $("resetProgressBtn").onclick = async () => {
      await fetch("/api/progress?studentId=" + encodeURIComponent(getStudentId()), { method: "DELETE" });
      await loadProgress();
      $("statusText").textContent = "Öğrenci ilerlemesi sıfırlandı.";
    };

    function encodeWav16kMono(audioBuffer) {
      const targetRate = 16000;
      const input = audioBuffer.getChannelData(0);
      const ratio = audioBuffer.sampleRate / targetRate;
      const outLen = Math.max(1, Math.round(input.length / ratio));
      const samples = new Int16Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const srcIdx = Math.min(input.length - 1, Math.round(i * ratio));
        const clamped = Math.max(-1, Math.min(1, input[srcIdx]));
        samples[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      }
      const buffer = new ArrayBuffer(44 + samples.length * 2);
      const view = new DataView(buffer);
      const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
      writeStr(0, "RIFF");
      view.setUint32(4, 36 + samples.length * 2, true);
      writeStr(8, "WAVE");
      writeStr(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, targetRate, true);
      view.setUint32(28, targetRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeStr(36, "data");
      view.setUint32(40, samples.length * 2, true);
      let offset = 44;
      for (let i = 0; i < samples.length; i++, offset += 2) {
        view.setInt16(offset, samples[i], true);
      }
      return new Blob([buffer], { type: "audio/wav" });
    }

    async function convertBlobToWav(blob) {
      try {
        const ctx = new AudioContext();
        const arrayBuf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrayBuf);
        await ctx.close();
        return encodeWav16kMono(decoded);
      } catch {
        return blob;
      }
    }

    $("micBtn").onclick = async () => {
      if (!isRecording) {
        try {
          // ÖNEMLİ: noiseSuppression ve autoGainControl kapatılır; aksi halde tarayıcı
          // /mmm/, /nnn/, /rrr/, /sss/, /fff/ gibi sürekli ünsüzleri "arka plan gürültüsü" sanıp siler!
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              channelCount: 1,
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });
          audioChunks = [];
          mediaRecorder = new MediaRecorder(stream);
          mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunks.push(e.data); };
          mediaRecorder.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            $("micBtn").disabled = true;
            $("statusText").textContent = "Ses analiz ediliyor...";
            const rawBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
            const wavBlob = await convertBlobToWav(rawBlob);
            await sendAudio(wavBlob);
            $("micBtn").disabled = false;
          };
          mediaRecorder.start();
          isRecording = true;
          $("micBtn").classList.add("recording");
          $("micBtn").textContent = "⏹ Kaydediliyor... Durdur";
          $("statusText").textContent = "Şimdi sesi söyleyin ve bitince durdurun.";
        } catch (err) {
          $("statusText").textContent = "Mikrofon izni alınamadı: " + err.message;
        }
      } else {
        isRecording = false;
        $("micBtn").classList.remove("recording");
        $("micBtn").textContent = "🎤 Mikrofona Bas ve Söyle";
        mediaRecorder.stop();
      }
    };

    async function sendAudio(blob) {
      const form = new FormData();
      const ext = blob.type.includes("wav") ? "wav" : "webm";
      form.append("audio", blob, "kayit." + ext);
      form.append("target", selectedTarget);
      form.append("mode", selectedMode);
      form.append("engine", $("engineSelect").value);
      form.append("studentId", getStudentId());

      try {
        const res = await fetch("/api/analyze", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) {
          $("statusText").textContent = "Hata: " + (data.error || res.statusText);
          return;
        }
        renderResult(data);
        if (data.savedToProgress) {
          await loadProgress();
        }
        $("statusText").textContent = "Analiz tamamlandı.";
      } catch (err) {
        $("statusText").textContent = "Sunucuya erişilemedi: " + err.message;
      }
    }

    function renderResult(data) {
      $("resultCard").classList.remove("hidden");
      $("starsDisplay").textContent = "★".repeat(data.stars) + "☆".repeat(3 - data.stars);
      $("childFeedback").textContent = data.feedbackChild;
      $("scoreLabel").textContent = "Doğruluk Skoru: " + data.score + " / 100 " + (data.isCorrect ? "(Başarılı)" : "(Tekrar Dene)");
      const bar = $("scoreBar");
      bar.style.width = data.score + "%";
      bar.style.background = data.score >= 75 ? "var(--ok)" : data.score >= 45 ? "var(--warn)" : "var(--err)";
      $("teacherFeedback").textContent = "Öğretmen Notu: " + data.feedbackTeacher;

      $("letterNameWarn").classList.toggle("hidden", !data.usedLetterNameInsteadOfSound);
      const warnBox = $("extraWarnings");
      if (data.warnings && data.warnings.length > 0) {
        warnBox.textContent = data.warnings.join(" ");
        warnBox.classList.remove("hidden");
      } else {
        warnBox.classList.add("hidden");
      }

      $("metaRow").innerHTML =
        "<span>Duyulan: <strong>" + (data.heard || "—") + "</strong></span>" +
        "<span>Motor: <strong>" + data.engine + "</strong></span>" +
        "<span>D1 Kayıt: <strong>" + (data.savedToProgress ? "Kaydedildi" : "—") + "</strong></span>" +
        "<span>Süre: <strong>" + data.latencyMs + " ms</strong></span>";
    }

    init();
  </script>
</body>
</html>`;
}
