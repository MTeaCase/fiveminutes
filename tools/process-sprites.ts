import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const RAW_DIR = path.resolve('assets/raw/sprites')
const OUT_DIR = path.resolve('public/assets/sprites')
const CANVAS_W = 1024
const CANVAS_H = 1536
const BOTTOM_PAD = 0
const TOP_PAD = 48

type RGB = [number, number, number]

function colorDist(r1: number, g1: number, b1: number, [r2, g2, b2]: RGB): number {
  const dr = r1 - r2
  const dg = g1 - g2
  const db = b1 - b2
  return Math.sqrt(dr * dr + dg * dg + db * db)
}

function detectCornerBg(data: Buffer, w: number, h: number): RGB {
  const coords: Array<[number, number]> = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
  ]
  let r = 0
  let g = 0
  let b = 0
  for (const [x, y] of coords) {
    const idx = (Math.max(0, y) * w + Math.max(0, x)) * 4
    r += data[idx]!
    g += data[idx + 1]!
    b += data[idx + 2]!
  }
  return [Math.round(r / coords.length), Math.round(g / coords.length), Math.round(b / coords.length)]
}

async function processSprite(filePath: string, outPath: string) {
  const { data, info } = await sharp(filePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const w = info.width
  const h = info.height
  const bg = detectCornerBg(data, w, h)
  const isGreenScreen = bg[1] > 160 && bg[1] > bg[0] + 50 && bg[1] > bg[2] + 50
  const hardTol = isGreenScreen ? 78 : 34
  const softTol = isGreenScreen ? 115 : 58

  // Edge-connected BFS flood fill to remove exterior solid background without eating white hair/eyes inside
  const visited = new Uint8Array(w * h)
  const queue = new Int32Array(w * h)
  let head = 0
  let tail = 0

  const trySeed = (x: number, y: number) => {
    const p = y * w + x
    if (visited[p]) return
    const idx = p * 4
    if (colorDist(data[idx]!, data[idx + 1]!, data[idx + 2]!, bg) <= hardTol) {
      visited[p] = 1
      queue[tail++] = p
    }
  }

  for (let x = 0; x < w; x++) {
    trySeed(x, 0)
    trySeed(x, h - 1)
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y)
    trySeed(w - 1, y)
  }

  while (head < tail) {
    const p = queue[head++]!
    const x = p % w
    const y = (p - x) / w
    data[p * 4 + 3] = 0

    const neighbors = [
      x > 0 ? p - 1 : -1,
      x + 1 < w ? p + 1 : -1,
      y > 0 ? p - w : -1,
      y + 1 < h ? p + w : -1,
    ]
    for (const np of neighbors) {
      if (np < 0 || visited[np]) continue
      const idx = np * 4
      if (colorDist(data[idx]!, data[idx + 1]!, data[idx + 2]!, bg) <= hardTol) {
        visited[np] = 1
        queue[tail++] = np
      }
    }
  }

  // Soft feathering + green-spill suppression on border pixels adjacent to removed background
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x
      if (visited[p]) continue
      const touchesBg = visited[p - 1] || visited[p + 1] || visited[p - w] || visited[p + w]
      if (!touchesBg) continue
      const idx = p * 4
      const dist = colorDist(data[idx]!, data[idx + 1]!, data[idx + 2]!, bg)
      if (dist < softTol) {
        const factor = Math.max(0, Math.min(1, (dist - hardTol * 0.5) / (softTol - hardTol * 0.5)))
        data[idx + 3] = Math.round(data[idx + 3]! * factor)
      }
      if (isGreenScreen) {
        const maxRB = Math.max(data[idx]!, data[idx + 2]!)
        if (data[idx + 1]! > maxRB) {
          data[idx + 1] = Math.round((data[idx + 1]! + maxRB) / 2)
        }
      }
    }
  }

  // Trim transparent bounding box, then fit & bottom-align onto uniform canvas
  const trimmed = await sharp(data, { raw: { width: w, height: h, channels: 4 } })
    .trim()
    .toBuffer({ resolveWithObject: true })

  const maxW = CANVAS_W - 64
  const maxH = CANVAS_H - TOP_PAD - BOTTOM_PAD
  const scale = Math.min(maxW / trimmed.info.width, maxH / trimmed.info.height)
  const targetW = Math.max(1, Math.round(trimmed.info.width * scale))
  const targetH = Math.max(1, Math.round(trimmed.info.height * scale))

  const resized = await sharp(trimmed.data).resize(targetW, targetH, { kernel: sharp.kernel.lanczos3 }).png().toBuffer()

  const left = Math.round((CANVAS_W - targetW) / 2)
  const top = CANVAS_H - BOTTOM_PAD - targetH

  await sharp({
    create: { width: CANVAS_W, height: CANVAS_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: resized, left, top }])
    .png({ compressionLevel: 9 })
    .toFile(outPath)

  console.log(`✓ ${path.basename(filePath)} -> public/assets/sprites/${path.basename(outPath)} (bg=${isGreenScreen ? 'green' : `rgb(${bg.join(',')})`})`)
}

async function main() {
  await fs.mkdir(RAW_DIR, { recursive: true })
  await fs.mkdir(OUT_DIR, { recursive: true })

  const entries = await fs.readdir(RAW_DIR)
  const images = entries.filter(f => /\.(png|jpe?g|webp)$/i.test(f))

  if (!images.length) {
    console.log('assets/raw/sprites/ 目录目前为空。请把在 Gemini 网页版抽好的纯色背景立绘放入该目录后再运行 npm run process:sprites。')
    return
  }

  for (const file of images) {
    const base = path.parse(file).name
    await processSprite(path.join(RAW_DIR, file), path.join(OUT_DIR, `${base}.png`))
  }
  console.log(`\n全部完成：共处理 ${images.length} 张立绘。`)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
