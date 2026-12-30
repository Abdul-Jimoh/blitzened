import { RATE, RECORDING_TYPE, recordingOf } from '../recording'

/** Answering aloud. A tap starts it and a tap, or a pause, ends it. Holding the button while speaking works too, and so does typing. */
const MOST_MS = 30_000
const SILENCE_MS = 1_600
const TAP_MS = 350
/** A microphone that opens slower than this was waiting for somebody to answer the browser's question. */
const ASKED_MS = 700

const kindOfRecording = () => ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t))

/** The recording as plain sound, whatever this browser recorded it in. */
async function plain(audio: Blob): Promise<Uint8Array<ArrayBuffer>> {
  const context = new AudioContext()
  try {
    const sound = await context.decodeAudioData(await audio.arrayBuffer())
    const slower = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * RATE)), RATE)
    const source = slower.createBufferSource()
    source.buffer = sound
    source.connect(slower.destination)
    source.start()
    return recordingOf((await slower.startRendering()).getChannelData(0))
  } finally {
    void context.close()
  }
}

export function listenIn(form: HTMLElement, field: HTMLTextAreaElement, level: (value: number | null) => void, changed: () => void, microphone: (open: boolean) => void, tidy: (words: string) => string): void {
  const button = form.querySelector<HTMLButtonElement>('[data-voice]')
  const note = form.querySelector<HTMLElement>('.voice-note')
  const wrong = form.querySelector<HTMLElement>('.wrong')
  if (!button || !note || !wrong || typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return
  button.hidden = note.hidden = false
  let stream: MediaStream | undefined
  let recorder: MediaRecorder | undefined
  let pressed = 0
  let keep = true
  let timers: number[] = []
  let listener: AudioContext | undefined
  let asking = false
  let allowed = false

  const say = (text: string) => { wrong.hidden = false; wrong.textContent = text; changed() }
  const end = (use: boolean) => {
    keep = use
    if (recorder?.state === 'recording') recorder.stop()
  }
  const quiet = () => {
    for (const t of timers.splice(0)) clearInterval(t)
    void listener?.close()
    listener = undefined
    level(null)
  }
  /** The microphone is open only while it is needed. The page's own sound can't be itself again before. */
  const letGo = () => {
    quiet()
    for (const t of stream?.getTracks() ?? []) t.stop()
    stream = undefined
    button.textContent = 'Tap and say it'
    microphone(false)
  }

  const start = () => {
    if (!stream) return
    quiet()
    const chunks: Blob[] = []
    const type = kindOfRecording()
    recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 })
    recorder.ondataavailable = (e) => chunks.push(e.data)
    recorder.onstop = () => {
      letGo()
      if (keep) void write(new Blob(chunks, { type: recorder?.mimeType || type || 'audio/webm' }))
    }
    keep = true
    recorder.start()
    button.textContent = 'Listening. Tap to end'
    wrong.hidden = true
    follow(stream)
    timers.push(window.setTimeout(() => end(true), MOST_MS))
  }

  /** The lamp climbs with the voice and never falls while somebody speaks, so it can't flicker. */
  const follow = (from: MediaStream) => {
    listener = new AudioContext()
    const meter = listener.createAnalyser()
    listener.createMediaStreamSource(from).connect(meter)
    const wave = new Float32Array(meter.fftSize)
    let top = 0
    let heard = 0
    timers.push(window.setInterval(() => {
      if (recorder?.state !== 'recording') return
      meter.getFloatTimeDomainData(wave)
      const loud = Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length)
      if (loud > 0.015) heard = performance.now()
      top = Math.max(top, Math.min(1, loud * 9))
      level(top)
      if (heard && performance.now() - heard > SILENCE_MS && performance.now() - pressed > 1200) end(true)
    }, 80))
  }

  const write = async (audio: Blob) => {
    button.disabled = true
    button.textContent = 'Writing it down'
    try {
      const res = await fetch('/api/voice', { method: 'POST', headers: { 'content-type': RECORDING_TYPE }, body: await plain(audio) })
      const answer = await res.json() as { ok: boolean; text?: string; why?: string }
      if (answer.ok && answer.text) {
        field.value = tidy(answer.text)
        const how = form.querySelector<HTMLInputElement>('input[name=how]')
        if (how) how.value = 'aloud'
        field.focus()
      } else say(answer.why === 'day' || answer.why === 'total' || answer.why === 'tries' ? "Today's listening is used up. Type it, or use the sample answer." : "That wasn't clear. Say it again, or type it.")
    } catch {
      say('That could not be written down. Type it instead.')
    }
    button.disabled = false
    button.textContent = 'Tap and say it'
  }

  const press = async () => {
    if (recorder?.state === 'recording') return end(true)
    if (asking) return
    pressed = performance.now()
    if (stream?.active) return start()
    asking = true
    microphone(true)
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true } }).catch(() => undefined)
    asking = false
    // Nobody should speak into a question from their browser, so whoever may have been asked one is told when it is their turn.
    if (stream && allowed && performance.now() - pressed < ASKED_MS) start()
    else if (stream) {
      button.textContent = 'Ready. Tap and say it'
      timers.push(window.setTimeout(letGo, MOST_MS))
    } else { microphone(false); button.hidden = note.hidden = true; say('No microphone, then. Type it instead.'); field.focus() }
    allowed = true
  }
  button.addEventListener('pointerdown', (e) => { button.setPointerCapture(e.pointerId); void press() })
  button.addEventListener('pointerup', (e) => {
    const box = button.getBoundingClientRect()
    const away = e.clientX < box.left - 20 || e.clientX > box.right + 20 || e.clientY < box.top - 20 || e.clientY > box.bottom + 20
    if (away) end(false)
    else if (performance.now() - pressed > TAP_MS) end(true)
  })
  button.addEventListener('pointercancel', () => end(false))
  button.addEventListener('contextmenu', (e) => e.preventDefault())
  button.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') end(false)
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); void press() }
  })
}
