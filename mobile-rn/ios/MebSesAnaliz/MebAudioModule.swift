import Foundation
import AVFoundation

@objc(MebAudio)
class MebAudio: NSObject, AVSpeechSynthesizerDelegate {
  private var recorder: AVAudioRecorder?
  private var recordingUrl: URL?
  private var player: AVPlayer?
  private let synthesizer = AVSpeechSynthesizer()
  private var ttsResolve: RCTPromiseResolveBlock?

  override init() {
    super.init()
    synthesizer.delegate = self
  }

  @objc
  static func requiresMainQueueSetup() -> Bool {
    return false
  }

  @objc
  func startRecording(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    let session = AVAudioSession.sharedInstance()
    session.requestRecordPermission { granted in
      if !granted {
        reject("PERMISSION_DENIED", "Mikrofon izni verilmedi.", nil)
        return
      }
      do {
        try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker])
        try session.setActive(true)
        let fileUrl = FileManager.default.temporaryDirectory.appendingPathComponent("meb_rec_\(Int(Date().timeIntervalSince1970 * 1000)).wav")
        let settings: [String: Any] = [
          AVFormatIDKey: Int(kAudioFormatLinearPCM),
          AVSampleRateKey: 16000,
          AVNumberOfChannelsKey: 1,
          AVLinearPCMBitDepthKey: 16,
          AVLinearPCMIsFloatKey: false,
          AVLinearPCMIsBigEndianKey: false,
        ]
        self.recorder = try AVAudioRecorder(url: fileUrl, settings: settings)
        self.recordingUrl = fileUrl
        self.recorder?.record()
        resolve(true)
      } catch {
        reject("RECORD_START_ERROR", error.localizedDescription, error)
      }
    }
  }

  @objc
  func stopRecording(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    recorder?.stop()
    recorder = nil
    resolve(recordingUrl?.absoluteString)
  }

  @objc
  func playUrl(_ urlString: String, appKey: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    guard let url = URL(string: urlString) else {
      reject("PLAYBACK_ERROR", "Geçersiz ses adresi.", nil)
      return
    }
    var assetOptions: [String: Any] = [:]
    if let key = appKey, !key.isEmpty {
      assetOptions["AVURLAssetHTTPHeaderFieldsKey"] = ["X-App-Key": key]
    }
    let asset = AVURLAsset(url: url, options: assetOptions)
    let item = AVPlayerItem(asset: asset)
    player = AVPlayer(playerItem: item)
    player?.play()
    resolve(true)
  }

  @objc
  func speakOffline(_ text: String, rate: Double, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    synthesizer.stopSpeaking(at: .immediate)
    ttsResolve = resolve
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = AVSpeechSynthesisVoice(language: "tr-TR")
    utterance.rate = Float(max(0.25, min(0.6, rate * 0.55)))
    synthesizer.speak(utterance)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    ttsResolve?(true)
    ttsResolve = nil
  }

  @objc
  func stopPlayback(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    player?.pause()
    player = nil
    synthesizer.stopSpeaking(at: .immediate)
    resolve(true)
  }

  @objc
  func getStorageItem(_ key: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    resolve(UserDefaults.standard.string(forKey: key))
  }

  @objc
  func setStorageItem(_ key: String, value: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    UserDefaults.standard.set(value, forKey: key)
    resolve(true)
  }
}
