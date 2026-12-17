/**
 * Original alert tones for Lorekeeper.
 * These are synthesized waveforms, not samples from another project.
 * Run: node scripts/make-sounds.mjs
 */
import { mkdirSync, writeFileSync } from "node:fs"

const RATE = 22050

function tone(freq, seconds, { gain = 0.35, decay = 4, harmonics = [] } = {}) {
  const n = Math.floor(RATE * seconds)
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const env = Math.exp(-decay * t) * Math.min(1, t / 0.008)
    let sample = Math.sin(2 * Math.PI * freq * t)
    for (const [ratio, amount] of harmonics) sample += amount * Math.sin(2 * Math.PI * freq * ratio * t)
    out[i] = sample * env * gain
  }
  return out
}

function mix(parts) {
  const n = parts.reduce((max, part) => Math.max(max, part.at + part.samples.length), 0)
  const out = new Float64Array(n)
  for (const part of parts) {
    for (let i = 0; i < part.samples.length; i++) out[part.at + i] += part.samples[i]
  }
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  if (peak > 0.95) {
    const scale = 0.95 / peak
    for (let i = 0; i < out.length; i++) out[i] *= scale
  }
  return out
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++) {
    const clipped = Math.max(-1, Math.min(1, samples[i]))
    data.writeInt16LE(Math.round(clipped * 32767), i * 2)
  }
  const buf = Buffer.alloc(44 + data.length)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + data.length, 4)
  buf.write("WAVE", 8)
  buf.write("fmt ", 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(RATE, 24)
  buf.writeUInt32LE(RATE * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(data.length, 40)
  data.copy(buf, 44)
  return buf
}

const sounds = {
  chime: mix([
    { at: 0, samples: tone(659.25, 0.18, { gain: 0.4, decay: 6 }) },
    { at: Math.floor(RATE * 0.12), samples: tone(880, 0.28, { gain: 0.42, decay: 4, harmonics: [[2, 0.15]] }) }
  ]),
  bell: mix([{ at: 0, samples: tone(740, 0.5, { gain: 0.45, decay: 3.2, harmonics: [[2.01, 0.25], [3, 0.08]] }) }]),
  alarm: mix([
    { at: 0, samples: tone(523.25, 0.12, { gain: 0.38, decay: 2 }) },
    { at: Math.floor(RATE * 0.13), samples: tone(784, 0.12, { gain: 0.38, decay: 2 }) },
    { at: Math.floor(RATE * 0.26), samples: tone(523.25, 0.16, { gain: 0.4, decay: 3 }) }
  ]),
  click: mix([{ at: 0, samples: tone(1568, 0.07, { gain: 0.3, decay: 28, harmonics: [[2.4, 0.2]] }) }])
}

mkdirSync("assets/sounds", { recursive: true })
for (const [name, samples] of Object.entries(sounds)) {
  const file = `assets/sounds/${name}.wav`
  writeFileSync(file, wav(samples))
  console.log(file, samples.length)
}
