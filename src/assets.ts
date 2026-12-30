import type { Chapter, StoryNode } from './story'

export const extensions = {
  backgrounds: ['png', 'jpg', 'webp', 'jpeg'],
  sprites: ['png'],
  cg: ['png', 'jpg', 'webp', 'jpeg'],
  bgm: ['mp3', 'ogg', 'wav', 'm4a', 'webm'],
  voice: ['wav', 'mp3'],
} as const
export type AssetKind = keyof typeof extensions
export type Asset = { kind: AssetKind; id: string }
export const assetLabels: Record<AssetKind, string> = {
  backgrounds: '背景', sprites: '立绘', cg: 'CG', bgm: '音乐', voice: '配音',
}
export const voicedSpeaker = '沈知意'

export function voiceAsset(chapter: string, node: StoryNode): Asset | undefined {
  if (node.type !== 'dialogue' || (!node.voice && node.speaker !== voicedSpeaker)) return
  const id = node.voice?.replace(/^\/?assets\/voice\//, '') ?? chapter + '/' + node.id
  return { kind: 'voice', id }
}

export function assetPaths({ kind, id }: Asset): string[] {
  const parts = id.split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\:?*"< >|#%]/.test(part.replaceAll(' ', '')))) return []
  const base = 'assets/' + kind + '/' + id
  if (extensions[kind].some(ext => id.toLowerCase().endsWith('.' + ext))) return [base]
  return extensions[kind].map(ext => base + '.' + ext)
}

export function referencedAssets(chapters: Chapter[]): Asset[] {
  const found = new Map<string, Asset>()
  const add = (kind: AssetKind, id?: string | null) => {
    if (id) found.set(kind + '/' + id, { kind, id })
  }
  for (const chapter of chapters) {
    for (const node of chapter.nodes) {
      if ('bg' in node) add('backgrounds', node.bg)
      if ('sprite' in node) add('sprites', node.sprite)
      if ('cg' in node) add('cg', node.cg)
      if ('bgm' in node) add('bgm', node.bgm)
      add('voice', voiceAsset(chapter.id, node)?.id)
    }
  }
  return [...found.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
}
