export type State = Record<string, number | boolean>
export type Mode = 'normal' | 'thought'
export type Position = 'left' | 'center' | 'right'

type Node<T extends string, P> = { id: string; type: T } & P
export type Option = { text: string; effects?: State; goto: string }
export type StoryNode =
  | Node<'scene', { bg?: string; bgm?: string | null; clearSprite?: boolean; clearCg?: boolean; transition?: 'fade' | 'none' }>
  | Node<'narration', { text: string; sprite?: string | null; cg?: string | null }>
  | Node<'dialogue', { speaker: string; text: string; sprite?: string | null; position?: Position; mode?: Mode; distanceMeters?: number; voiceStyle?: string; voice?: string }>
  | Node<'cg', { cg: string; text?: string; speaker?: string; mode?: Mode }>
  | Node<'choice', { prompt?: string; options: Option[] }>
  | Node<'jump', { goto: string; condition?: State }>
  | Node<'ending', { endingId: string; title: string; subtitle: string; summary: string }>

export type Manifest = { title: string; subtitle: string; chapters: string[]; initialState: State }
export type Chapter = { id: string; title: string; nextChapter?: string; nodes: StoryNode[] }

export function validateStory(manifest: Manifest, chapters: Chapter[]) {
  if (!manifest.chapters.length || new Set(manifest.chapters).size !== manifest.chapters.length) {
    throw new Error('章节列表为空或存在重复章节。')
  }
  for (const [index, chapter] of chapters.entries()) {
    if (chapter.id !== manifest.chapters[index]) throw new Error('章节 ID 与文件名不一致。')
    const ids = new Set(chapter.nodes.map(node => node.id))
    if (!ids.size || ids.size !== chapter.nodes.length) throw new Error(chapter.id + ' 节点为空或 ID 重复。')
    if (chapter.nextChapter && !manifest.chapters.includes(chapter.nextChapter)) {
      throw new Error(chapter.id + ' 的下一章不存在。')
    }
    for (const node of chapter.nodes) {
      const targets = node.type === 'jump' ? [node.goto] : node.type === 'choice' ? node.options.map(option => option.goto) : []
      if ((node.type === 'choice' && !targets.length) || targets.some(target => !ids.has(target))) {
        throw new Error(chapter.id + '/' + node.id + ' 的分支目标无效。')
      }
    }
  }
}

export function matches(state: State, condition: State = {}) {
  return Object.entries(condition).every(([key, expected]) => {
    const comparison = key.match(/^(.*)_(gte|lte)$/)
    if (!comparison) return Object.hasOwn(state, key) && state[key] === expected
    const actual = state[comparison[1]!]
    return typeof actual === 'number' && typeof expected === 'number'
      && (comparison[2] === 'gte' ? actual >= expected : actual <= expected)
  })
}

export function applyEffects(state: State, effects: State = {}): State {
  return { ...state, ...Object.fromEntries(Object.entries(effects).map(([key, effect]) => {
    const previous = Object.hasOwn(state, key) ? state[key] : undefined
    return [key, typeof effect === 'number' ? (typeof previous === 'number' ? previous : 0) + effect : effect]
  })) }
}
