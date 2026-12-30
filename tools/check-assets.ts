import fs from 'node:fs/promises'
import path from 'node:path'
import { assetLabels, assetPaths, referencedAssets, type AssetKind } from '../src/assets'
import { validateStory, type Chapter, type Manifest } from '../src/story'

const PUBLIC_DIR = path.resolve('public')
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'story/manifest.json')
const CHAPTERS_DIR = path.join(PUBLIC_DIR, 'story/chapters')

async function fileExists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

async function main() {
  const manifest = JSON.parse(await fs.readFile(MANIFEST_PATH, 'utf8')) as Manifest
  const chapters: Chapter[] = []

  for (const id of manifest.chapters) {
    const ch = JSON.parse(await fs.readFile(path.join(CHAPTERS_DIR, `${id}.json`), 'utf8')) as Chapter
    chapters.push(ch)
  }

  validateStory(manifest, chapters)
  const assets = referencedAssets(chapters)

  const summary: Record<AssetKind, { total: number; ok: number; missing: string[] }> = {
    backgrounds: { total: 0, ok: 0, missing: [] },
    sprites: { total: 0, ok: 0, missing: [] },
    cg: { total: 0, ok: 0, missing: [] },
    bgm: { total: 0, ok: 0, missing: [] },
    voice: { total: 0, ok: 0, missing: [] },
  }

  for (const asset of assets) {
    const candidates = assetPaths(asset).map(rel => path.join(PUBLIC_DIR, rel))
    let found = false
    for (const c of candidates) {
      if (await fileExists(c)) {
        found = true
        break
      }
    }
    const bucket = summary[asset.kind]
    bucket.total += 1
    if (found) bucket.ok += 1
    else bucket.missing.push(asset.id)
  }

  console.log(`\n《${manifest.title}》剧本与资产校验报告（共 ${chapters.length} 章）`)
  console.log('─'.repeat(56))
  for (const kind of Object.keys(summary) as AssetKind[]) {
    const b = summary[kind]
    console.log(`${assetLabels[kind].padEnd(4)} | ${String(b.ok).padStart(3)} / ${String(b.total).padEnd(3)} 已就绪`)
    if (b.missing.length && kind !== 'voice') {
      console.log(`       缺失: ${b.missing.join(', ')}`)
    } else if (b.missing.length && kind === 'voice') {
      console.log(`       待合成配音: ${b.missing.length} 句（运行 npm run gen:voice -- --dry-run 预览）`)
    }
  }
  console.log('─'.repeat(56))
}

main().catch(err => {
  console.error('校验失败：', err)
  process.exit(1)
})
