import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { voicedSpeaker } from '../src/assets'
import type { Chapter, Manifest } from '../src/story'

const MANIFEST_PATH = path.resolve('public/story/manifest.json')
const CHAPTERS_DIR = path.resolve('public/story/chapters')
const VOICE_DIR = path.resolve('public/assets/voice')
const VOICE_CACHE_PATH = path.join(VOICE_DIR, 'manifest.json')

type VoiceCache = Record<string, { hash: string; file: string; generatedAt: string }>

type Task = {
  key: string
  chapterId: string
  nodeId: string
  text: string
  mode: string
  voiceStyle?: string
  hash: string
  outPath: string
}

function parseArgs() {
  const args = process.argv.slice(2)
  const get = (flag: string) => {
    const idx = args.indexOf(flag)
    return idx >= 0 ? args[idx + 1] : undefined
  }
  return {
    chapter: get('--chapter'),
    limit: Number(get('--limit') ?? '999'),
    delay: Number(get('--delay') ?? '1800'),
    concurrency: Math.max(1, Math.min(5, Number(get('--concurrency') ?? '3'))),
    voice: get('--voice') ?? 'Leda',
    models: (get('--models') ?? get('--model') ?? 'gemini-3.8-flash-tts,gemini-3.8-flash-lite-tts,gemini-3.1-flash-tts-preview')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
    dryRun: args.includes('--dry-run'),
    force: args.includes('--force'),
  }
}

function pcm16ToWav(pcm: Buffer, sampleRate = 24000, channels = 1): Buffer {
  const header = Buffer.alloc(44)
  const byteRate = sampleRate * channels * 2
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(channels, 22)
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(byteRate, 28)
  header.writeUInt16LE(channels * 2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, pcm])
}

async function sleep(ms: number) {
  await new Promise(resolve => setTimeout(resolve, ms))
}

class KeyPool {
  private entries: Array<{ key: string; model: string; label: string; cooldownUntil: number; exhausted: boolean }>
  private cursor = 0

  constructor(keys: string[], models: string[]) {
    this.entries = []
    for (const model of models) {
      keys.forEach((key, idx) => {
        this.entries.push({
          key,
          model,
          label: `Key#${idx + 1}/${model.replace(/^gemini-/, '')}`,
          cooldownUntil: 0,
          exhausted: false,
        })
      })
    }
  }

  hasAlive() {
    return this.entries.some(e => !e.exhausted)
  }

  async acquire(): Promise<{ key: string; model: string; label: string } | null> {
    while (this.hasAlive()) {
      const now = Date.now()
      for (let i = 0; i < this.entries.length; i++) {
        const idx = (this.cursor + i) % this.entries.length
        const e = this.entries[idx]!
        if (!e.exhausted && e.cooldownUntil <= now) {
          this.cursor = (idx + 1) % this.entries.length
          return { key: e.key, model: e.model, label: e.label }
        }
      }
      const nextReady = Math.min(...this.entries.filter(e => !e.exhausted).map(e => e.cooldownUntil))
      const waitMs = Math.max(500, Math.min(15000, nextReady - now))
      await sleep(waitMs)
    }
    return null
  }

  markCooldown(key: string, model: string, ms: number) {
    const e = this.entries.find(x => x.key === key && x.model === model)
    if (e) e.cooldownUntil = Date.now() + ms
  }

  markExhausted(key: string, model: string) {
    const e = this.entries.find(x => x.key === key && x.model === model)
    if (e) e.exhausted = true
  }
}

async function synthesizeGemini(
  apiKey: string,
  model: string,
  text: string,
  voiceName: string,
  mode: string,
  voiceStyle?: string,
): Promise<Buffer> {
  const persona = mode === 'thought'
    ? 'Speak the following Mandarin Chinese galgame inner-monologue line as a petite, cute, youthful silver-haired anime girl (classic Japanese visual novel / anime CV style, bright high-pitched cute voice, fast lively flustered tsundere inner thoughts, vivid comedic or shy emotional swings, expressive anime acting).'
    : 'Speak the following Mandarin Chinese galgame line as a petite, cute, youthful silver-haired anime girl (classic Japanese visual novel / anime CV style, high-pitched clear sweet voice, slight cool tsundere composure, natural breathy pauses, expressive anime acting, NOT robotic newsreader).'
  const style = voiceStyle ? ` Emotion direction: ${voiceStyle}.` : ''
  const prompt = `${persona}${style} Read ONLY the exact Chinese line inside the quotes:\n"${text}"`

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    }),
  })

  if (!res.ok) {
    const errText = await res.text()
    const err = new Error(`HTTP ${res.status}: ${errText.slice(0, 240)}`) as Error & { status?: number; body?: string }
    err.status = res.status
    err.body = errText
    throw err
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> }
    }>
  }

  const inline = json.candidates?.[0]?.content?.parts?.find(p => p.inlineData?.data)?.inlineData
  if (!inline?.data) throw new Error('EMPTY_AUDIO: 响应中未包含音频数据')

  const raw = Buffer.from(inline.data, 'base64')
  if (raw.length < 2000) throw new Error(`EMPTY_AUDIO: 音频数据过短 (${raw.length}B)`)

  const mime = inline.mimeType ?? ''
  if (mime.includes('wav')) return raw
  const rateMatch = mime.match(/rate=(\d+)/)
  const rate = rateMatch ? Number(rateMatch[1]) : 24000
  return pcm16ToWav(raw, rate, 1)
}

async function main() {
  const opts = parseArgs()
  const rawKeys = process.env.GEMINI_API_KEYS || process.env.GEMINI_API_KEY || ''
  const keys = rawKeys
    .split(/[\s,;]+/)
    .map(k => k.trim())
    .filter(Boolean)

  if (!opts.dryRun && !keys.length) {
    console.error('请设置环境变量 GEMINI_API_KEYS（多个 Key 用逗号分隔）或 GEMINI_API_KEY。')
    process.exit(1)
  }

  const manifest = JSON.parse(await fs.readFile(MANIFEST_PATH, 'utf8')) as Manifest
  const chapterIds = opts.chapter ? [opts.chapter] : manifest.chapters

  let cache: VoiceCache = {}
  try {
    cache = JSON.parse(await fs.readFile(VOICE_CACHE_PATH, 'utf8')) as VoiceCache
  } catch {
    cache = {}
  }

  const tasks: Task[] = []
  for (const chId of chapterIds) {
    const ch = JSON.parse(await fs.readFile(path.join(CHAPTERS_DIR, `${chId}.json`), 'utf8')) as Chapter
    for (const node of ch.nodes) {
      if (node.type !== 'dialogue' || node.speaker !== voicedSpeaker) continue
      const key = `${chId}/${node.id}`
      const mode = node.mode ?? 'normal'
      const hash = crypto
        .createHash('sha256')
        .update(JSON.stringify({ text: node.text, mode, voiceStyle: node.voiceStyle ?? '', voice: opts.voice, v: 2 }))
        .digest('hex')
      const outPath = path.join(VOICE_DIR, chId, `${node.id}.wav`)

      let exists = false
      try {
        const stat = await fs.stat(outPath)
        exists = stat.size > 2000
      } catch {
        exists = false
      }

      if (!opts.force && exists) continue
      tasks.push({ key, chapterId: chId, nodeId: node.id, text: node.text, mode, voiceStyle: node.voiceStyle, hash, outPath })
    }
  }

  console.log(`待合成配音：${tasks.length} 句（上限 ${opts.limit}，并发 ${opts.concurrency}，Key 数 ${keys.length}，声线 ${opts.voice}，模型池 ${opts.models.join(', ')}）`)
  if (opts.dryRun) {
    for (const t of tasks.slice(0, 15)) {
      console.log(`  [dry-run] ${t.key} (${t.mode}): ${t.text.slice(0, 36)}`)
    }
    if (tasks.length > 15) console.log(`  ... 其余 ${tasks.length - 15} 句`)
    return
  }

  const batch = tasks.slice(0, opts.limit)
  const pool = new KeyPool(keys, opts.models)
  let nextIdx = 0
  let done = 0
  let failed = 0
  let savePromise = Promise.resolve()

  const persistCache = () => {
    savePromise = savePromise.then(async () => {
      await fs.mkdir(VOICE_DIR, { recursive: true })
      await fs.writeFile(VOICE_CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8')
    })
    return savePromise
  }

  const worker = async () => {
    while (true) {
      const idx = nextIdx++
      if (idx >= batch.length) return
      const task = batch[idx]!
      let ok = false

      for (let attempt = 1; attempt <= 4; attempt++) {
        const slot = await pool.acquire()
        if (!slot) {
          console.error('所有 Key 均已触及配额上限，停止剩余任务（已完成进度已保存，稍后可断点续传）。')
          return
        }

        try {
          const wav = await synthesizeGemini(slot.key, slot.model, task.text, opts.voice, task.mode, task.voiceStyle)
          await fs.mkdir(path.dirname(task.outPath), { recursive: true })
          await fs.writeFile(task.outPath, wav)
          cache[task.key] = { hash: task.hash, file: `${task.chapterId}/${task.nodeId}.wav`, generatedAt: new Date().toISOString() }
          await persistCache()
          done += 1
          console.log(`✓ [${done}/${batch.length}] (${slot.label}) ${task.key} -> ${task.text.slice(0, 26)}`)
          pool.markCooldown(slot.key, slot.model, opts.delay)
          ok = true
          break
        } catch (err) {
          const e = err as Error & { status?: number; body?: string }
          if (e.status === 429) {
            const isDaily = /per.?day|daily|quota/i.test(e.body ?? '')
            if (isDaily && attempt >= 2) {
              console.warn(`! ${slot.label} 触发日配额上限，移出本轮轮询`)
              pool.markExhausted(slot.key, slot.model)
            } else {
              console.warn(`! ${slot.label} 触发 429 限流，冷却 35s 并切换下一个槽位`)
              pool.markCooldown(slot.key, slot.model, 35000)
            }
          } else if (e.status === 400 || e.status === 403 || e.status === 404) {
            console.warn(`! ${slot.label} 不可用 (${e.status})，移出轮询`)
            pool.markExhausted(slot.key, slot.model)
          } else {
            console.warn(`! ${task.key} 第 ${attempt} 次重试 (${e.message.slice(0, 90)})`)
            await sleep(1500)
          }
        }
      }

      if (!ok) {
        failed += 1
        console.error(`✗ ${task.key} 最终失败，已跳过`)
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(opts.concurrency, Math.max(1, keys.length)) }, () => worker()))
  await savePromise
  console.log(`\n本轮结束：成功 ${done} 句，失败 ${failed} 句，剩余 ${Math.max(0, tasks.length - done)} 句。`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
