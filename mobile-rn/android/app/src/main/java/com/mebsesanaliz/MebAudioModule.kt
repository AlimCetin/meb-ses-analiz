package com.mebsesanaliz

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Bare React Native yerli ses, TTS ve kalıcı depolama modülü:
 * - 16 kHz mono 16-bit PCM WAV kayıt (UNPROCESSED / VOICE_RECOGNITION: r, n, m seslerini gürültü filtresi silmez)
 * - MediaPlayer ile sunucu /api/tts WAV oynatma
 * - Android TextToSpeech (tr-TR) ile çevrimdışı Türkçe seslendirme
 * - SharedPreferences ile anonim studentId ve ayar kaydı
 */
class MebAudioModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val SAMPLE_RATE = 16000
    private const val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
    private const val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
    private const val PREFS_NAME = "meb_ses_analiz_prefs"
  }

  private val isRecording = AtomicBoolean(false)
  private var audioRecord: AudioRecord? = null
  private var recordingThread: Thread? = null
  private var rawPcmFile: File? = null

  private var mediaPlayer: MediaPlayer? = null
  private var textToSpeech: TextToSpeech? = null
  private var ttsReady = false

  override fun getName(): String = "MebAudio"

  @SuppressLint("MissingPermission")
  private fun createBestAudioRecord(bufferSize: Int): AudioRecord {
    // UNPROCESSED ve VOICE_RECOGNITION kaynakları r/n/m/s/f gibi yumuşak ünsüzleri gürültü sanıp bastırmaz
    val sources = intArrayOf(
      MediaRecorder.AudioSource.UNPROCESSED,
      MediaRecorder.AudioSource.VOICE_RECOGNITION,
      MediaRecorder.AudioSource.MIC,
    )
    for (source in sources) {
      try {
        val candidate = AudioRecord(source, SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT, bufferSize)
        if (candidate.state == AudioRecord.STATE_INITIALIZED) {
          return candidate
        }
        candidate.release()
      } catch (_: Exception) {
        // Bir sonraki ses kaynağına düş
      }
    }
    throw IllegalStateException("Mikrofon (AudioRecord) başlatılamadı.")
  }

  @ReactMethod
  fun startRecording(promise: Promise) {
    try {
      val granted = ContextCompat.checkSelfPermission(
        reactContext,
        Manifest.permission.RECORD_AUDIO,
      ) == PackageManager.PERMISSION_GRANTED

      if (!granted) {
        promise.reject("PERMISSION_DENIED", "Mikrofon izni verilmedi.")
        return
      }

      if (isRecording.get()) {
        promise.resolve(true)
        return
      }

      stopMediaPlayerInternal()

      val minBuf = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT)
      val bufferSize = maxOf(minBuf * 2, 4096)
      val recorder = createBestAudioRecord(bufferSize)

      val pcmFile = File(reactContext.cacheDir, "meb_recording_raw.pcm")
      if (pcmFile.exists()) pcmFile.delete()
      rawPcmFile = pcmFile

      audioRecord = recorder
      isRecording.set(true)
      recorder.startRecording()

      val thread = Thread({
        val data = ByteArray(bufferSize)
        try {
          FileOutputStream(pcmFile).use { fos ->
            while (isRecording.get()) {
              val read = recorder.read(data, 0, data.size)
              if (read > 0) {
                fos.write(data, 0, read)
              }
            }
          }
        } catch (_: Exception) {
          // Durdurma esnasında akış kapatılabilir
        }
      }, "MebAudioRecorderThread")

      recordingThread = thread
      thread.start()
      promise.resolve(true)
    } catch (e: Exception) {
      cleanupRecorder()
      promise.reject("RECORD_START_ERROR", e.message ?: "Kayıt başlatılamadı.", e)
    }
  }

  @ReactMethod
  fun stopRecording(promise: Promise) {
    try {
      if (!isRecording.getAndSet(false)) {
        promise.resolve(null)
        return
      }

      try {
        audioRecord?.stop()
      } catch (_: Exception) {
        // Zaten durmuş olabilir
      }

      try {
        recordingThread?.join(1500)
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
      }

      val pcmFile = rawPcmFile
      cleanupRecorder()

      if (pcmFile == null || !pcmFile.exists() || pcmFile.length() == 0L) {
        promise.resolve(null)
        return
      }

      // Eski geçici WAV dosyalarını temizle
      reactContext.cacheDir.listFiles { _, name ->
        name.startsWith("meb_rec_") && name.endsWith(".wav")
      }?.forEach { it.delete() }

      val wavFile = File(reactContext.cacheDir, "meb_rec_${System.currentTimeMillis()}.wav")
      writePcmToWav(pcmFile, wavFile, SAMPLE_RATE, 1, 16)
      pcmFile.delete()

      promise.resolve("file://${wavFile.absolutePath}")
    } catch (e: Exception) {
      cleanupRecorder()
      promise.reject("RECORD_STOP_ERROR", e.message ?: "Kayıt durdurulamadı.", e)
    }
  }

  private fun cleanupRecorder() {
    isRecording.set(false)
    try {
      audioRecord?.release()
    } catch (_: Exception) {
    }
    audioRecord = null
    recordingThread = null
  }

  private fun writePcmToWav(
    pcmFile: File,
    wavFile: File,
    sampleRate: Int,
    channels: Int,
    bitsPerSample: Int,
  ) {
    val pcmSize = pcmFile.length().toInt()
    val byteRate = sampleRate * channels * (bitsPerSample / 8)
    val blockAlign = channels * (bitsPerSample / 8)

    val header = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
    header.put("RIFF".toByteArray(Charsets.US_ASCII))
    header.putInt(36 + pcmSize)
    header.put("WAVE".toByteArray(Charsets.US_ASCII))
    header.put("fmt ".toByteArray(Charsets.US_ASCII))
    header.putInt(16)
    header.putShort(1) // PCM
    header.putShort(channels.toShort())
    header.putInt(sampleRate)
    header.putInt(byteRate)
    header.putShort(blockAlign.toShort())
    header.putShort(bitsPerSample.toShort())
    header.put("data".toByteArray(Charsets.US_ASCII))
    header.putInt(pcmSize)

    FileOutputStream(wavFile).use { fos ->
      fos.write(header.array())
      FileInputStream(pcmFile).use { fis ->
        val buffer = ByteArray(8192)
        var bytesRead: Int
        while (fis.read(buffer).also { bytesRead = it } != -1) {
          fos.write(buffer, 0, bytesRead)
        }
      }
    }
  }

  @ReactMethod
  fun playUrl(url: String, appKey: String?, promise: Promise) {
    try {
      stopMediaPlayerInternal()
      val settled = AtomicBoolean(false)
      val player = MediaPlayer()
      mediaPlayer = player

      player.setAudioAttributes(
        AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
          .build(),
      )

      val headers = HashMap<String, String>()
      if (!appKey.isNullOrBlank()) {
        headers["X-App-Key"] = appKey.trim()
      }

      player.setDataSource(reactContext, Uri.parse(url), headers)
      player.setOnPreparedListener { mp ->
        mp.start()
      }
      player.setOnCompletionListener { mp ->
        mp.release()
        if (mediaPlayer === mp) mediaPlayer = null
        if (settled.compareAndSet(false, true)) {
          promise.resolve(true)
        }
      }
      player.setOnErrorListener { mp, what, extra ->
        mp.release()
        if (mediaPlayer === mp) mediaPlayer = null
        if (settled.compareAndSet(false, true)) {
          promise.reject("PLAYBACK_ERROR", "Ses çalınamadı (what=$what, extra=$extra)")
        }
        true
      }
      player.prepareAsync()
    } catch (e: Exception) {
      stopMediaPlayerInternal()
      promise.reject("PLAYBACK_ERROR", e.message ?: "Ses oynatılamadı.", e)
    }
  }

  @ReactMethod
  fun speakOffline(text: String, rate: Double, promise: Promise) {
    val settled = AtomicBoolean(false)
    val utteranceId = UUID.randomUUID().toString()

    val runSpeak: (TextToSpeech) -> Unit = { tts ->
      try {
        tts.language = Locale.forLanguageTag("tr-TR")
        tts.setSpeechRate(rate.toFloat().coerceIn(0.4f, 1.5f))
        tts.setPitch(1.05f)
        tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(id: String?) {}
          override fun onDone(id: String?) {
            if (id == utteranceId && settled.compareAndSet(false, true)) {
              promise.resolve(true)
            }
          }

          @Deprecated("Deprecated in Java")
          override fun onError(id: String?) {
            if (id == utteranceId && settled.compareAndSet(false, true)) {
              promise.reject("TTS_ERROR", "Cihaz içi seslendirme başarısız.")
            }
          }

          override fun onError(id: String?, errorCode: Int) {
            if (id == utteranceId && settled.compareAndSet(false, true)) {
              promise.reject("TTS_ERROR", "Cihaz içi seslendirme hatası ($errorCode).")
            }
          }
        })
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId)
      } catch (e: Exception) {
        if (settled.compareAndSet(false, true)) {
          promise.reject("TTS_ERROR", e.message ?: "TTS başlatılamadı.", e)
        }
      }
    }

    val existing = textToSpeech
    if (existing != null && ttsReady) {
      runSpeak(existing)
      return
    }

    textToSpeech = TextToSpeech(reactContext) { status ->
      if (status == TextToSpeech.SUCCESS) {
        ttsReady = true
        textToSpeech?.let(runSpeak)
      } else if (settled.compareAndSet(false, true)) {
        promise.reject("TTS_INIT_ERROR", "Android TTS motoru başlatılamadı.")
      }
    }
  }

  @ReactMethod
  fun stopPlayback(promise: Promise) {
    stopMediaPlayerInternal()
    try {
      textToSpeech?.stop()
    } catch (_: Exception) {
    }
    promise.resolve(true)
  }

  @ReactMethod
  fun getStorageItem(key: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      promise.resolve(prefs.getString(key, null))
    } catch (e: Exception) {
      promise.reject("STORAGE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setStorageItem(key: String, value: String, promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      prefs.edit().putString(key, value).apply()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("STORAGE_ERROR", e.message, e)
    }
  }

  private fun stopMediaPlayerInternal() {
    val mp = mediaPlayer
    mediaPlayer = null
    if (mp != null) {
      try {
        if (mp.isPlaying) mp.stop()
      } catch (_: Exception) {
      }
      try {
        mp.release()
      } catch (_: Exception) {
      }
    }
  }

  override fun invalidate() {
    cleanupRecorder()
    stopMediaPlayerInternal()
    try {
      textToSpeech?.stop()
      textToSpeech?.shutdown()
    } catch (_: Exception) {
    }
    textToSpeech = null
    ttsReady = false
    super.invalidate()
  }
}
