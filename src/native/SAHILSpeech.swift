// SAHILSpeech — free, on-device speech recognition for SAHIL using Apple's
// Speech framework (English-India + Hindi). Runs as a tiny background app so
// it gets its own Speech Recognition permission.
//
// Protocol: argv[1] = request FIFO, argv[2] = response FIFO.
// Requests (one JSON per line):  {"id":"1","path":"/x.wav","mode":"auto"|"en"|"hi"}
// Responses (one JSON per line): {"type":"ready",...} / {"type":"result","id":"1","text":"…","locale":"en-IN","confidence":0.9}
import Foundation
@preconcurrency import Speech

func log(_ s: String) { FileHandle.standardError.write((s + "\n").data(using: .utf8)!) }

let args = CommandLine.arguments
guard args.count >= 3 else { log("usage: SAHILSpeech <requestFifo> <responseFifo>"); exit(2) }

// Ask for permission (shows the system prompt the first time).
let authSem = DispatchSemaphore(value: 0)
var auth: SFSpeechRecognizerAuthorizationStatus = .notDetermined
SFSpeechRecognizer.requestAuthorization { s in auth = s; authSem.signal() }
authSem.wait()

guard let out = FileHandle(forWritingAtPath: args[2]) else { log("cannot open response fifo"); exit(3) }
let writeLock = NSLock()
func send(_ obj: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: obj) else { return }
  writeLock.lock(); defer { writeLock.unlock() }
  out.write(d); out.write("\n".data(using: .utf8)!)
}

let callbackQueue = OperationQueue()
callbackQueue.maxConcurrentOperationCount = 4
var recognizers: [String: SFSpeechRecognizer] = [:]
for id in ["en-IN", "hi-IN"] {
  if let r = SFSpeechRecognizer(locale: Locale(identifier: id)) { r.queue = callbackQueue; recognizers[id] = r }
}

let authName: String = {
  switch auth {
  case .authorized: return "authorized"
  case .denied: return "denied"
  case .restricted: return "restricted"
  default: return "notDetermined"
  }
}()
send([
  "type": "ready",
  "auth": authName,
  "locales": recognizers.map { ["id": $0.key, "available": $0.value.isAvailable, "onDevice": $0.value.supportsOnDeviceRecognition] },
])

let context = ["Sahil", "Hello Sahil", "Hey Sahil", "SAHIL", "साहिल", "Chrome", "YouTube", "VS Code", "Notepad", "screenshot"]

func recognize(_ r: SFSpeechRecognizer, _ url: URL) -> (String, Double) {
  let req = SFSpeechURLRecognitionRequest(url: url)
  req.shouldReportPartialResults = false
  if r.supportsOnDeviceRecognition { req.requiresOnDeviceRecognition = true }
  req.contextualStrings = context
  if #available(macOS 13.0, *) { req.addsPunctuation = true }
  let sem = DispatchSemaphore(value: 0)
  var text = ""
  var conf = 0.0
  var done = false
  let lock = NSLock()
  let task = r.recognitionTask(with: req) { result, error in
    lock.lock(); defer { lock.unlock() }
    if done { return }
    if let result = result, result.isFinal {
      text = result.bestTranscription.formattedString
      let segs = result.bestTranscription.segments
      conf = segs.isEmpty ? 0 : segs.map { Double($0.confidence) }.reduce(0, +) / Double(segs.count)
      done = true; sem.signal()
    } else if error != nil {
      done = true; sem.signal()
    }
  }
  if sem.wait(timeout: .now() + 15) == .timedOut { task.cancel() }
  return (text, conf)
}

func handle(_ line: Data) {
  guard let obj = try? JSONSerialization.jsonObject(with: line) as? [String: Any],
        let id = obj["id"] as? String, let path = obj["path"] as? String else { return }
  let mode = (obj["mode"] as? String) ?? "auto"
  let url = URL(fileURLWithPath: path)
  let wanted: [String] = mode == "en" ? ["en-IN"] : mode == "hi" ? ["hi-IN"] : ["en-IN", "hi-IN"]
  // One recognizer at a time (running two in parallel makes one return nothing).
  // English first — it also covers romanised Hinglish; Hindi only when English
  // isn't confident.
  var results: [String: (String, Double)] = [:]
  for loc in wanted {
    guard let r = recognizers[loc], r.isAvailable else { continue }
    let res = recognize(r, url)
    results[loc] = res
    if loc == "en-IN" && mode == "auto" && !res.0.isEmpty && res.1 >= 0.6 { break }
  }
  var best = ("", 0.0, "")
  for (loc, r) in results where !r.0.isEmpty {
    let score = r.1 + (loc == "en-IN" ? 0.04 : 0) + (r.1 == 0 ? 0.3 : 0) // on-device Hindi reports 0 confidence
    if best.0.isEmpty || score > best.1 { best = (r.0, score, loc) }
  }
  var alts: [[String: Any]] = []
  for (loc, r) in results { alts.append(["locale": loc, "text": r.0, "confidence": r.1]) }
  send(["type": "result", "id": id, "text": best.0, "locale": best.2, "confidence": best.1, "alternatives": alts])
}

guard let input = FileHandle(forReadingAtPath: args[1]) else { log("cannot open request fifo"); exit(4) }
let work = DispatchQueue(label: "sahil.speech.work") // one utterance at a time
var buffer = Data()
while true {
  let chunk = input.availableData
  if chunk.isEmpty { break } // SAHIL closed the pipe: exit
  buffer.append(chunk)
  while let nl = buffer.firstIndex(of: 10) {
    let line = Data(buffer[buffer.startIndex..<nl])
    buffer = Data(buffer[(nl + 1)...])
    if !line.isEmpty {
      work.async { handle(line) }
    }
  }
}
exit(0)
