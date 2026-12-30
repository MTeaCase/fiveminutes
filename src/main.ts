import './style.css'
import { GameAudio } from './audio'
import { assetLabels, referencedAssets, voiceAsset, type Asset, type AssetKind } from './assets'
import { applyEffects, matches, validateStory, type Chapter, type Manifest, type Mode, type Position, type State, type StoryNode } from './story'
import { findAsset, publicUrl } from './web-assets'

type BacklogEntry = {
  speaker: string
  text: string
  mode: Mode
  distanceMeters?: number
  voice?: Asset
}

type SaveSlot = {
  slot: number
  savedAt: string
  chapterId: string
  chapterTitle: string
  nodeIndex: number
  bg: string | null
  sprite: string | null
  spritePos: Position
  cg: string | null
  bgm: string | null
  state: State
  preview: string
  backlog: BacklogEntry[]
}

type UserSettings = {
  bgmVolume: number
  voiceVolume: number
  textSpeed: number
}

type ModalKind = null | 'save' | 'load' | 'backlog' | 'settings' | 'extra' | 'assets'

const SAVE_KEY = 'wumi_gal_saves_v2'
const QUICKSAVE_KEY = 'wumi_gal_quicksave_v2'
const SETTINGS_KEY = 'wumi_gal_settings_v2'
const ENDINGS_KEY = 'wumi_gal_endings_v2'
const defaultSettings: UserSettings = { bgmVolume: 0.5, voiceVolume: 0.9, textSpeed: 28 }

const CG_LIST = [
  { id: 'cg_01_strawberry', label: 'CG 01 · 午后天台的草莓大福' },
  { id: 'cg_02_balcony_rain', label: 'CG 02 · 雨夜阳台的五米独白' },
  { id: 'cg_03_fireworks_te', label: 'CG 03 · 夏夜烟花的零米距离' },
]

const BGM_LIST = [
  { id: 'bgm_daily', label: '日常 · 校园晴空' },
  { id: 'bgm_sunset', label: '黄昏 · 余晖同行' },
  { id: 'bgm_melancholy', label: '微酸 · 细雨独白' },
  { id: 'bgm_finale', label: '高潮 · 夏夜烟花' },
]

class ClassicGalEngine {
  private root: HTMLElement
  private audio = new GameAudio()
  private manifest!: Manifest
  private chapters = new Map<string, Chapter>()
  private settings: UserSettings = this.loadSettings()
  private urlCache = new Map<string, string | undefined>()

  private screen: 'title' | 'playing' | 'ending' = 'title'
  private modal: ModalKind = null
  private cgPreviewUrl: string | null = null
  private uiHidden = false
  private autoPlay = false
  private skipMode = false
  private chapterCardTimer: number | null = null

  private chapterId = ''
  private nodeIndex = 0
  private state: State = {}
  private currentBg: string | null = null
  private activeBgSlot: 'A' | 'B' = 'A'
  private currentSprite: string | null = null
  private currentSpritePos: Position = 'center'
  private currentCg: string | null = null
  private currentBgm: string | null = null
  private currentVoice: { asset: Asset; thought: boolean } | null = null
  private backlog: BacklogEntry[] = []

  private fullText = ''
  private displayedText = ''
  private typingTimer: number | null = null
  private autoTimer: number | null = null
  private toastTimer: number | null = null
  private isTyping = false
  private wheelLockUntil = 0

  // Persistent DOM refs (zero-flicker updates)
  private stageEl!: HTMLElement
  private bgA!: HTMLElement
  private bgB!: HTMLElement
  private spriteWrap!: HTMLElement
  private spriteImg!: HTMLImageElement
  private cgEl!: HTMLElement
  private titleEl!: HTMLElement
  private endingEl!: HTMLElement
  private chapterCardEl!: HTMLElement
  private uiEl!: HTMLElement
  private topChapterEl!: HTMLElement
  private nameRowEl!: HTMLElement
  private nameplateEl!: HTMLElement
  private voiceReplayBtn!: HTMLButtonElement
  private thoughtTagEl!: HTMLElement
  private textboxEl!: HTMLElement
  private textEl!: HTMLElement
  private caretEl!: HTMLElement
  private autoBtn!: HTMLButtonElement
  private skipBtn!: HTMLButtonElement
  private restoreBtn!: HTMLButtonElement
  private choicesEl!: HTMLElement
  private modalHostEl!: HTMLElement
  private toastEl!: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
    this.audio.setVolume(this.settings.bgmVolume, this.settings.voiceVolume)
    window.addEventListener('keydown', this.handleKeydown)
  }

  async init() {
    const mRes = await fetch(publicUrl('story/manifest.json'), { cache: 'no-store' })
    if (!mRes.ok) throw new Error('无法加载 story/manifest.json')
    this.manifest = (await mRes.json()) as Manifest

    const list: Chapter[] = []
    for (const id of this.manifest.chapters) {
      const cRes = await fetch(publicUrl(`story/chapters/${id}.json`), { cache: 'no-store' })
      if (!cRes.ok) throw new Error(`无法加载章节 ${id}`)
      const ch = (await cRes.json()) as Chapter
      this.chapters.set(id, ch)
      list.push(ch)
    }
    validateStory(this.manifest, list)

    this.mountShell()
    await this.renderTitle()
  }

  private async resolveUrl(asset: Asset): Promise<string | undefined> {
    const key = `${asset.kind}/${asset.id}`
    if (this.urlCache.has(key)) return this.urlCache.get(key)
    const url = await findAsset(asset)
    this.urlCache.set(key, url)
    return url
  }

  private preloadChapterAssets(ch: Chapter) {
    const seen = new Set<string>()
    for (const node of ch.nodes) {
      const pairs: Array<[AssetKind, string | null | undefined]> = []
      if ('bg' in node) pairs.push(['backgrounds', node.bg])
      if ('sprite' in node) pairs.push(['sprites', node.sprite])
      if ('cg' in node) pairs.push(['cg', node.cg])
      for (const [kind, id] of pairs) {
        if (!id) continue
        const key = `${kind}/${id}`
        if (seen.has(key)) continue
        seen.add(key)
        void this.resolveUrl({ kind, id }).then(url => {
          if (url) {
            const img = new Image()
            img.src = url
          }
        })
      }
    }
  }

  private mountShell() {
    this.root.innerHTML = `
      <div class="vn-root">
        <div class="vn-stage" id="vn-stage">
          <div class="vn-layer-bg" id="vn-bg-a"></div>
          <div class="vn-layer-bg" id="vn-bg-b"></div>
          <div class="vn-layer-sprite pos-center" id="vn-sprite-wrap">
            <img class="vn-sprite-img" id="vn-sprite-img" alt="" />
          </div>
          <div class="vn-layer-cg" id="vn-cg"></div>
          <div class="vn-click-catch" id="vn-click-catch"></div>

          <div class="vn-ui hidden-el" id="vn-ui">
            <div class="vn-top-chapter" id="vn-top-chapter"></div>
            <div class="vn-dialog-wrap" id="vn-dialog-wrap">
              <div class="vn-name-row" id="vn-name-row">
                <div class="vn-nameplate" id="vn-nameplate"></div>
                <button class="vn-voice-replay hidden-el" id="vn-voice-replay" title="重播当前语音">🔊</button>
                <span class="vn-thought-tag hidden-el" id="vn-thought-tag"></span>
              </div>
              <div class="vn-textbox" id="vn-textbox">
                <div class="vn-text" id="vn-text"></div>
                <div class="vn-caret hidden-el" id="vn-caret">▼</div>
                <div class="vn-sysbar" id="vn-sysbar">
                  <button class="vn-sysbtn" data-sys="qsave" title="快速存档">快存</button>
                  <button class="vn-sysbtn" data-sys="qload" title="快速读档">快读</button>
                  <button class="vn-sysbtn" data-sys="save">存档</button>
                  <button class="vn-sysbtn" data-sys="load">读档</button>
                  <button class="vn-sysbtn" data-sys="backlog" title="滚轮上滚也可打开">历史</button>
                  <button class="vn-sysbtn" id="vn-btn-auto" data-sys="auto">自动</button>
                  <button class="vn-sysbtn" id="vn-btn-skip" data-sys="skip">快进</button>
                  <button class="vn-sysbtn" data-sys="hide" title="右键或 H 键">隐藏</button>
                  <button class="vn-sysbtn" data-sys="settings">设置</button>
                  <button class="vn-sysbtn" data-sys="title">标题</button>
                </div>
              </div>
            </div>
          </div>

          <button class="vn-restore-bar hidden-el" id="vn-restore-btn">恢复界面 (右键 / H)</button>
          <div class="vn-choices hidden-el" id="vn-choices"></div>
          <div class="vn-chapter-card" id="vn-chapter-card"></div>
          <div class="vn-title" id="vn-title"></div>
          <div class="vn-ending hidden-el" id="vn-ending"></div>
          <div id="vn-modal-host"></div>
          <div class="vn-toast" id="vn-toast"></div>
        </div>
      </div>
    `

    const q = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(`#${id}`)!
    this.stageEl = q('vn-stage')
    this.bgA = q('vn-bg-a')
    this.bgB = q('vn-bg-b')
    this.spriteWrap = q('vn-sprite-wrap')
    this.spriteImg = q<HTMLImageElement>('vn-sprite-img')
    this.cgEl = q('vn-cg')
    this.titleEl = q('vn-title')
    this.endingEl = q('vn-ending')
    this.chapterCardEl = q('vn-chapter-card')
    this.uiEl = q('vn-ui')
    this.topChapterEl = q('vn-top-chapter')
    this.nameRowEl = q('vn-name-row')
    this.nameplateEl = q('vn-nameplate')
    this.voiceReplayBtn = q<HTMLButtonElement>('vn-voice-replay')
    this.thoughtTagEl = q('vn-thought-tag')
    this.textboxEl = q('vn-textbox')
    this.textEl = q('vn-text')
    this.caretEl = q('vn-caret')
    this.autoBtn = q<HTMLButtonElement>('vn-btn-auto')
    this.skipBtn = q<HTMLButtonElement>('vn-btn-skip')
    this.restoreBtn = q<HTMLButtonElement>('vn-restore-btn')
    this.choicesEl = q('vn-choices')
    this.modalHostEl = q('vn-modal-host')
    this.toastEl = q('vn-toast')

    // Click stage or dialog to advance
    q('vn-click-catch').addEventListener('click', () => void this.advance())
    q('vn-dialog-wrap').addEventListener('click', () => void this.advance())
    this.chapterCardEl.addEventListener('click', () => this.hideChapterCard())

    // Right-click toggles UI visibility (classic Galgame muscle memory)
    this.stageEl.addEventListener('contextmenu', e => {
      if (this.screen !== 'playing' || this.modal) return
      e.preventDefault()
      this.toggleUiHidden()
    })

    // Mouse wheel up = Backlog, wheel down = Advance
    this.stageEl.addEventListener('wheel', e => {
      if (this.screen !== 'playing' || this.modal || this.cgPreviewUrl) return
      const now = Date.now()
      if (now < this.wheelLockUntil) return
      this.wheelLockUntil = now + 220
      if (e.deltaY < -10) {
        this.openModal('backlog')
      } else if (e.deltaY > 10) {
        void this.advance()
      }
    }, { passive: true })

    // Voice replay button
    this.voiceReplayBtn.addEventListener('click', e => {
      e.stopPropagation()
      if (!this.currentVoice) return
      this.audio.unlock()
      void this.audio.playVoice(this.currentVoice.asset, this.currentVoice.thought)
    })

    // Restore UI button
    this.restoreBtn.addEventListener('click', e => {
      e.stopPropagation()
      this.toggleUiHidden(false)
    })

    // System bar buttons
    q('vn-sysbar').addEventListener('click', e => {
      e.stopPropagation()
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-sys]')
      if (!btn) return
      switch (btn.dataset.sys) {
        case 'qsave': this.quickSave(); break
        case 'qload': void this.quickLoad(); break
        case 'save': this.openModal('save'); break
        case 'load': this.openModal('load'); break
        case 'backlog': this.openModal('backlog'); break
        case 'auto': this.toggleAuto(); break
        case 'skip': this.toggleSkip(); break
        case 'hide': this.toggleUiHidden(true); break
        case 'settings': this.openModal('settings'); break
        case 'title': void this.returnToTitle(); break
      }
    })
  }

  private showToast(msg: string) {
    this.toastEl.textContent = msg
    this.toastEl.classList.add('show')
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('show')
    }, 1800)
  }

  // ==================== STORAGE ====================
  private loadSettings(): UserSettings {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY)
      return raw ? { ...defaultSettings, ...JSON.parse(raw) } : { ...defaultSettings }
    } catch {
      return { ...defaultSettings }
    }
  }

  private saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings))
    this.audio.setVolume(this.settings.bgmVolume, this.settings.voiceVolume)
  }

  private loadSaves(): Record<number, SaveSlot> {
    try {
      const raw = localStorage.getItem(SAVE_KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  }

  private latestSave(): SaveSlot | undefined {
    const all = Object.values(this.loadSaves())
    const qs = this.readQuickSave()
    if (qs) all.push(qs)
    return all.sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0]
  }

  private readQuickSave(): SaveSlot | undefined {
    try {
      const raw = localStorage.getItem(QUICKSAVE_KEY)
      return raw ? (JSON.parse(raw) as SaveSlot) : undefined
    } catch {
      return undefined
    }
  }

  private loadEndings(): string[] {
    try {
      const raw = localStorage.getItem(ENDINGS_KEY)
      return raw ? (JSON.parse(raw) as string[]) : []
    } catch {
      return []
    }
  }

  private recordEnding(endingId: string) {
    const list = new Set(this.loadEndings())
    list.add(endingId)
    localStorage.setItem(ENDINGS_KEY, JSON.stringify([...list]))
  }

  private makeSnapshot(slot: number): SaveSlot | null {
    const ch = this.chapters.get(this.chapterId)
    if (!ch) return null
    return {
      slot,
      savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      chapterId: this.chapterId,
      chapterTitle: ch.title,
      nodeIndex: this.nodeIndex,
      bg: this.currentBg,
      sprite: this.currentSprite,
      spritePos: this.currentSpritePos,
      cg: this.currentCg,
      bgm: this.currentBgm,
      state: { ...this.state },
      preview: this.fullText.slice(0, 48) || ch.title,
      backlog: this.backlog.slice(-80),
    }
  }

  private quickSave() {
    const snap = this.makeSnapshot(0)
    if (!snap) return
    localStorage.setItem(QUICKSAVE_KEY, JSON.stringify(snap))
    this.showToast('✦ 已快速存档')
  }

  private async quickLoad() {
    const qs = this.readQuickSave()
    if (!qs) {
      this.showToast('尚无快速存档')
      return
    }
    await this.loadFromSlot(qs)
    this.showToast('✦ 已读取快速存档')
  }

  private saveToSlot(slot: number) {
    const snap = this.makeSnapshot(slot)
    if (!snap) return
    const saves = this.loadSaves()
    saves[slot] = snap
    localStorage.setItem(SAVE_KEY, JSON.stringify(saves))
    this.closeModal()
    this.showToast(`✦ 已保存到存档 #${slot}`)
  }

  // ==================== VISUAL LAYER UPDATES (NO FLICKER) ====================
  private async setBackground(bg: string | null) {
    if (bg === this.currentBg) return
    this.currentBg = bg
    const nextSlot = this.activeBgSlot === 'A' ? 'B' : 'A'
    const nextEl = nextSlot === 'A' ? this.bgA : this.bgB
    const prevEl = nextSlot === 'A' ? this.bgB : this.bgA

    if (!bg) {
      nextEl.style.backgroundImage = ''
      nextEl.classList.remove('active')
      prevEl.classList.remove('active')
      return
    }

    const url = await this.resolveUrl({ kind: 'backgrounds', id: bg })
    if (this.currentBg !== bg) return
    nextEl.style.backgroundImage = url
      ? `url('${url}')`
      : 'linear-gradient(160deg, #1e3a5f, #334155)'
    nextEl.style.zIndex = '2'
    prevEl.style.zIndex = '1'
    nextEl.classList.add('active')
    window.setTimeout(() => {
      if (this.activeBgSlot === nextSlot) prevEl.classList.remove('active')
    }, 560)
    this.activeBgSlot = nextSlot
  }

  private async setSprite(sprite: string | null, pos?: Position) {
    if (pos && pos !== this.currentSpritePos) {
      this.currentSpritePos = pos
      this.spriteWrap.className = `vn-layer-sprite pos-${pos}`
    }
    if (sprite === this.currentSprite) return
    this.currentSprite = sprite

    if (!sprite) {
      this.spriteImg.classList.remove('visible', 'pop')
      return
    }

    const url = await this.resolveUrl({ kind: 'sprites', id: sprite })
    if (this.currentSprite !== sprite) return
    if (!url) {
      this.spriteImg.classList.remove('visible')
      return
    }

    this.spriteImg.src = url
    this.spriteImg.classList.add('visible')
    if (/panic|angry|blush/.test(sprite)) {
      this.spriteImg.classList.remove('pop')
      void this.spriteImg.offsetWidth
      this.spriteImg.classList.add('pop')
    }
  }

  private async setCg(cg: string | null) {
    if (cg === this.currentCg) return
    this.currentCg = cg
    if (!cg) {
      this.cgEl.classList.remove('active')
      return
    }
    const url = await this.resolveUrl({ kind: 'cg', id: cg })
    if (this.currentCg !== cg) return
    if (url) {
      this.cgEl.style.backgroundImage = `url('${url}')`
      this.cgEl.classList.add('active')
    }
  }

  // ==================== TITLE / CHAPTER CARD / ENDING ====================
  private async renderTitle() {
    this.screen = 'title'
    this.uiEl.classList.add('hidden-el')
    this.endingEl.classList.add('hidden-el')
    this.choicesEl.classList.add('hidden-el')
    this.restoreBtn.classList.add('hidden-el')
    this.titleEl.classList.remove('hidden-el')

    const [tBg, tSp] = await Promise.all([
      this.resolveUrl({ kind: 'backgrounds', id: 'bg_rooftop_sunset' }),
      this.resolveUrl({ kind: 'sprites', id: 'zhiyi_smile' }),
    ])

    const hasSave = Boolean(this.latestSave())
    const unlocked = this.loadEndings().length
    const particles = Array.from({ length: 14 }, (_, i) => {
      const left = 6 + ((i * 7) % 88)
      const dur = 7 + (i % 6) * 1.4
      const delay = -(i * 0.9)
      return `<span class="vn-particle" style="left:${left}%;--dur:${dur}s;--delay:${delay}s;"></span>`
    }).join('')

    this.titleEl.innerHTML = `
      <div class="vn-title-bg" style="${tBg ? `background-image:url('${tBg}')` : 'background:linear-gradient(155deg,#1e3a5f,#fb923c)'}"></div>
      <div class="vn-title-vignette"></div>
      <div class="vn-title-particles">${particles}</div>
      ${tSp ? `<img class="vn-title-heroine" src="${tSp}" alt="沈知意" />` : ''}
      <div class="vn-title-panel">
        <div>
          <div class="vn-logo-en">${this.esc(this.manifest.subtitle)}</div>
          <h1 class="vn-logo-cn">${this.esc(this.manifest.title)}</h1>
          <div class="vn-logo-divider"></div>
          <p class="vn-logo-tagline">只要拉开五米，就能听见她的真实心声。</p>
        </div>
        <div class="vn-menu">
          <button class="vn-menu-btn" data-t="start">开始游戏</button>
          <button class="vn-menu-btn" data-t="continue" ${hasSave ? '' : 'disabled'}>继续游戏</button>
          <button class="vn-menu-btn" data-t="load">读取存档</button>
          <button class="vn-menu-btn" data-t="extra">鉴赏 · 选章</button>
          <button class="vn-menu-btn" data-t="settings">系统设置</button>
          <div class="vn-title-foot">全 5 幕 · 221 句全语音 · 已收集结局 ${unlocked} / 3</div>
        </div>
      </div>
    `

    // Unlock subtle title BGM on first pointer click inside title screen
    this.titleEl.onclick = () => {
      this.audio.unlock()
      if (this.screen === 'title' && !this.currentBgm) {
        this.currentBgm = 'bgm_sunset'
        this.audio.setBgm('bgm_sunset')
      }
    }

    this.titleEl.querySelectorAll<HTMLButtonElement>('[data-t]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation()
        this.audio.unlock()
        switch (btn.dataset.t) {
          case 'start': void this.startChapter(this.manifest.chapters[0]!, true); break
          case 'continue': { const s = this.latestSave(); if (s) void this.loadFromSlot(s); break }
          case 'load': this.openModal('load'); break
          case 'extra': this.openModal('extra'); break
          case 'settings': this.openModal('settings'); break
        }
      })
    })
  }

  private async returnToTitle() {
    this.clearTimers()
    this.hideChapterCard()
    this.audio.stopVoice()
    this.audio.setBgm('bgm_sunset')
    this.currentBgm = 'bgm_sunset'
    await this.setCg(null)
    await this.setSprite(null)
    this.closeModal()
    await this.renderTitle()
  }

  private showChapterCard(title: string) {
    const [part, name] = title.split('：')
    this.chapterCardEl.innerHTML = `
      <div class="vn-chapter-card-num">${this.esc(part ?? title)}</div>
      <div class="vn-chapter-card-line"></div>
      <div class="vn-chapter-card-title">${this.esc(name ?? title)}</div>
    `
    this.chapterCardEl.classList.add('show')
    if (this.chapterCardTimer !== null) window.clearTimeout(this.chapterCardTimer)
    this.chapterCardTimer = window.setTimeout(() => this.hideChapterCard(), 1650)
  }

  private hideChapterCard() {
    if (this.chapterCardTimer !== null) {
      window.clearTimeout(this.chapterCardTimer)
      this.chapterCardTimer = null
    }
    this.chapterCardEl.classList.remove('show')
  }

  private showEnding(node: Extract<StoryNode, { type: 'ending' }>) {
    this.autoPlay = false
    this.skipMode = false
    this.syncPaceButtons()
    this.screen = 'ending'
    this.audio.stopVoice()
    this.recordEnding(node.endingId)
    const unlocked = this.loadEndings().length

    this.uiEl.classList.add('hidden-el')
    this.choicesEl.classList.add('hidden-el')
    this.endingEl.classList.remove('hidden-el')
    this.endingEl.innerHTML = `
      <div class="vn-ending-badge">ENDING · ${this.esc(node.endingId)}</div>
      <h2>${this.esc(node.title)}</h2>
      <div class="vn-logo-en" style="margin-bottom:14px;">${this.esc(node.subtitle)}</div>
      <p>${this.esc(node.summary)}</p>
      <div class="vn-ending-progress">✦ 结局图鉴收集进度：${unlocked} / 3</div>
      <div style="display:flex;gap:12px;">
        <button class="vn-menu-btn" id="end-title" style="min-width:160px;text-align:center;border-left:none;border:1px solid rgba(255,255,255,0.35);">返回标题</button>
        <button class="vn-menu-btn" id="end-extra" style="min-width:160px;text-align:center;border-left:none;border:1px solid rgba(249,168,212,0.5);">鉴赏与选章</button>
      </div>
    `
    this.endingEl.querySelector('#end-title')?.addEventListener('click', () => void this.returnToTitle())
    this.endingEl.querySelector('#end-extra')?.addEventListener('click', () => this.openModal('extra'))
  }

  // ==================== GAMEPLAY FLOW ====================
  private async startChapter(chapterId: string, resetState: boolean) {
    this.audio.unlock()
    this.clearTimers()
    this.closeModal()
    this.screen = 'playing'
    this.uiHidden = false
    this.autoPlay = false
    this.skipMode = false
    this.syncPaceButtons()

    this.chapterId = chapterId
    this.nodeIndex = 0
    if (resetState) {
      this.state = { ...this.manifest.initialState }
      this.backlog = []
    }
    this.currentVoice = null
    this.audio.stopVoice()
    await this.setCg(null)
    await this.setSprite(null)

    this.titleEl.classList.add('hidden-el')
    this.endingEl.classList.add('hidden-el')
    this.uiEl.classList.remove('hidden-el', 'ui-hidden')
    this.restoreBtn.classList.add('hidden-el')

    const ch = this.chapters.get(chapterId)
    if (ch) {
      this.preloadChapterAssets(ch)
      this.topChapterEl.textContent = ch.title
      this.showChapterCard(ch.title)
    }

    await this.enterNode()
  }

  private async loadFromSlot(save: SaveSlot) {
    this.audio.unlock()
    this.clearTimers()
    this.closeModal()
    this.hideChapterCard()
    this.screen = 'playing'
    this.uiHidden = false
    this.autoPlay = false
    this.skipMode = false
    this.syncPaceButtons()

    this.chapterId = save.chapterId
    this.nodeIndex = save.nodeIndex
    this.state = { ...save.state }
    this.backlog = [...save.backlog]
    this.currentBgm = save.bgm

    this.titleEl.classList.add('hidden-el')
    this.endingEl.classList.add('hidden-el')
    this.uiEl.classList.remove('hidden-el', 'ui-hidden')
    this.restoreBtn.classList.add('hidden-el')

    const ch = this.chapters.get(save.chapterId)
    if (ch) {
      this.preloadChapterAssets(ch)
      this.topChapterEl.textContent = ch.title
    }

    await this.setBackground(save.bg)
    await this.setSprite(save.sprite, save.spritePos)
    await this.setCg(save.cg)
    this.audio.setBgm(save.bgm)
    await this.enterNode()
  }

  private currentChapter() { return this.chapters.get(this.chapterId) }
  private currentNode() { return this.currentChapter()?.nodes[this.nodeIndex] }

  private clearTimers() {
    if (this.typingTimer !== null) {
      window.clearInterval(this.typingTimer)
      this.typingTimer = null
    }
    if (this.autoTimer !== null) {
      window.clearTimeout(this.autoTimer)
      this.autoTimer = null
    }
  }

  private async enterNode() {
    this.clearTimers()
    const ch = this.currentChapter()
    if (!ch) return

    while (this.nodeIndex < ch.nodes.length) {
      const node = ch.nodes[this.nodeIndex]!

      if (node.type === 'scene') {
        if (node.bg !== undefined) await this.setBackground(node.bg)
        if (node.clearSprite) await this.setSprite(null)
        if (node.clearCg) await this.setCg(null)
        if (node.bgm !== undefined) {
          this.currentBgm = node.bgm
          this.audio.setBgm(node.bgm)
        }
        this.nodeIndex += 1
        continue
      }

      if (node.type === 'jump') {
        if (matches(this.state, node.condition)) {
          const idx = ch.nodes.findIndex(n => n.id === node.goto)
          if (idx >= 0) {
            this.nodeIndex = idx
            continue
          }
        }
        this.nodeIndex += 1
        continue
      }

      if (node.type === 'ending') {
        this.showEnding(node)
        return
      }

      if (node.type === 'choice') {
        this.autoPlay = false
        this.skipMode = false
        this.syncPaceButtons()
        this.renderChoices(node)
        return
      }

      this.choicesEl.classList.add('hidden-el')

      if (node.type === 'narration') {
        if (node.sprite === null) await this.setSprite(null)
        else if (node.sprite) await this.setSprite(node.sprite)
        if (node.cg === null) await this.setCg(null)
        else if (node.cg) await this.setCg(node.cg)

        this.currentVoice = null
        this.audio.stopVoice()
        this.updateDialogChrome('', 'normal', undefined, false)
        this.backlog.push({ speaker: '', text: node.text, mode: 'normal' })
        this.startTypewriter(node.text)
        return
      }

      if (node.type === 'dialogue') {
        await this.setCg(null)
        if (node.sprite === null) await this.setSprite(null)
        else if (node.sprite) await this.setSprite(node.sprite, node.position)
        else if (node.position) await this.setSprite(this.currentSprite, node.position)

        const mode = node.mode ?? 'normal'
        const vAsset = voiceAsset(ch.id, node)
        this.currentVoice = vAsset ? { asset: vAsset, thought: mode === 'thought' } : null

        this.updateDialogChrome(node.speaker, mode, node.distanceMeters, Boolean(vAsset))
        this.backlog.push({
          speaker: node.speaker,
          text: node.text,
          mode,
          distanceMeters: node.distanceMeters,
          voice: vAsset,
        })

        void this.audio.playVoice(vAsset, mode === 'thought', () => {
          if (this.autoPlay && !this.isTyping && !this.modal && this.screen === 'playing') {
            this.scheduleAuto(650)
          }
        })
        this.startTypewriter(node.text)
        return
      }

      if (node.type === 'cg') {
        await this.setCg(node.cg)
        const text = node.text ?? ''
        const mode = node.mode ?? 'normal'
        this.currentVoice = null
        this.updateDialogChrome(node.speaker ?? '', mode, undefined, false)
        if (text) this.backlog.push({ speaker: node.speaker ?? '', text, mode })
        this.startTypewriter(text)
        return
      }
    }

    // Chapter finished -> auto-advance to next chapter with chapter card!
    if (ch.nextChapter && this.chapters.has(ch.nextChapter)) {
      this.chapterId = ch.nextChapter
      this.nodeIndex = 0
      const nextCh = this.chapters.get(this.chapterId)!
      this.preloadChapterAssets(nextCh)
      this.topChapterEl.textContent = nextCh.title
      this.showChapterCard(nextCh.title)
      await this.enterNode()
    } else {
      await this.returnToTitle()
    }
  }

  private updateDialogChrome(speaker: string, mode: Mode, distance: number | undefined, hasVoice: boolean) {
    const isThought = mode === 'thought'
    this.textboxEl.classList.toggle('thought', isThought)
    if (speaker) {
      this.nameRowEl.classList.remove('hidden-el')
      this.nameplateEl.textContent = speaker
      this.nameplateEl.classList.toggle('thought', isThought)
      this.voiceReplayBtn.classList.toggle('hidden-el', !hasVoice)
      if (isThought) {
        this.thoughtTagEl.textContent = `📡 ${(distance ?? 5.5).toFixed(1)}m · 心声`
        this.thoughtTagEl.classList.remove('hidden-el')
      } else {
        this.thoughtTagEl.classList.add('hidden-el')
      }
    } else {
      this.nameRowEl.classList.add('hidden-el')
    }
  }

  private renderChoices(node: Extract<StoryNode, { type: 'choice' }>) {
    this.choicesEl.classList.remove('hidden-el')
    this.choicesEl.innerHTML = `
      ${node.prompt ? `<div class="vn-choice-prompt">${this.esc(node.prompt)}</div>` : ''}
      ${node.options.map((o, i) => `<button class="vn-choice-btn" data-choice="${i}">${this.esc(o.text)}</button>`).join('')}
    `
    this.choicesEl.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach(btn => {
      btn.addEventListener('click', e => {
        e.stopPropagation()
        void this.pickChoice(Number(btn.dataset.choice))
      })
    })
  }

  private startTypewriter(text: string) {
    this.fullText = text
    if (this.skipMode || this.settings.textSpeed <= 5 || !text.length) {
      this.displayedText = text
      this.textEl.textContent = text
      this.isTyping = false
      this.caretEl.classList.remove('hidden-el')
      this.scheduleAuto()
      return
    }

    this.displayedText = ''
    this.textEl.textContent = ''
    this.isTyping = true
    this.caretEl.classList.add('hidden-el')

    let i = 0
    this.typingTimer = window.setInterval(() => {
      i += 1
      this.displayedText = this.fullText.slice(0, i)
      this.textEl.textContent = this.displayedText
      if (i >= this.fullText.length) {
        this.clearTimers()
        this.isTyping = false
        this.caretEl.classList.remove('hidden-el')
        this.scheduleAuto()
      }
    }, this.settings.textSpeed)
  }

  private scheduleAuto(overrideMs?: number) {
    if (this.modal || this.screen !== 'playing') return
    if (this.skipMode) {
      this.autoTimer = window.setTimeout(() => void this.advance(), 130)
    } else if (this.autoPlay) {
      // Wait for voice playback to finish naturally so lines are never cut off
      if (this.audio.isVoicePlaying() && overrideMs === undefined) return
      const wait = overrideMs ?? Math.max(1300, Math.min(4200, this.fullText.length * 68))
      this.autoTimer = window.setTimeout(() => void this.advance(), wait)
    }
  }

  private async advance() {
    if (this.screen !== 'playing' || this.modal) return
    if (this.chapterCardEl.classList.contains('show')) {
      this.hideChapterCard()
      return
    }
    if (this.uiHidden) {
      this.toggleUiHidden(false)
      return
    }
    const node = this.currentNode()
    if (!node || node.type === 'choice') return

    if (this.isTyping) {
      this.clearTimers()
      this.displayedText = this.fullText
      this.textEl.textContent = this.fullText
      this.isTyping = false
      this.caretEl.classList.remove('hidden-el')
      this.scheduleAuto()
      return
    }

    this.nodeIndex += 1
    await this.enterNode()
  }

  private async pickChoice(index: number) {
    const node = this.currentNode()
    const ch = this.currentChapter()
    if (!node || node.type !== 'choice' || !ch) return
    const opt = node.options[index]
    if (!opt) return

    this.choicesEl.classList.add('hidden-el')
    this.state = applyEffects(this.state, opt.effects)
    const idx = ch.nodes.findIndex(n => n.id === opt.goto)
    this.nodeIndex = idx >= 0 ? idx : this.nodeIndex + 1
    await this.enterNode()
  }

  private toggleAuto() {
    this.autoPlay = !this.autoPlay
    if (this.autoPlay) this.skipMode = false
    this.syncPaceButtons()
    this.showToast(this.autoPlay ? '✦ 自动播放：开' : '自动播放：关')
    if (this.autoPlay && !this.isTyping) this.scheduleAuto()
  }

  private toggleSkip() {
    this.skipMode = !this.skipMode
    if (this.skipMode) this.autoPlay = false
    this.syncPaceButtons()
    if (this.skipMode) this.scheduleAuto()
  }

  private syncPaceButtons() {
    this.autoBtn.classList.toggle('active', this.autoPlay)
    this.skipBtn.classList.toggle('active', this.skipMode)
  }

  private toggleUiHidden(force?: boolean) {
    this.uiHidden = force ?? !this.uiHidden
    this.uiEl.classList.toggle('ui-hidden', this.uiHidden)
    this.restoreBtn.classList.toggle('hidden-el', !this.uiHidden)
  }

  private handleKeydown = (e: KeyboardEvent) => {
    if (this.cgPreviewUrl) {
      if (e.key === 'Escape') {
        this.cgPreviewUrl = null
        this.renderModal()
      }
      return
    }
    if (this.modal) {
      if (e.key === 'Escape') this.closeModal()
      return
    }
    if (this.screen !== 'playing') return
    if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault()
      void this.advance()
    } else if (e.key.toLowerCase() === 'h') {
      this.toggleUiHidden()
    } else if (e.key.toLowerCase() === 's' && e.ctrlKey) {
      e.preventDefault()
      this.quickSave()
    }
  }

  // ==================== MODALS ====================
  private openModal(kind: ModalKind) {
    this.clearTimers()
    this.modal = kind
    this.renderModal()
  }

  private closeModal() {
    this.modal = null
    this.cgPreviewUrl = null
    this.modalHostEl.innerHTML = ''
    if (this.screen === 'playing' && !this.isTyping) this.scheduleAuto()
  }

  private renderModal() {
    if (!this.modal) {
      this.modalHostEl.innerHTML = ''
      return
    }

    let title = ''
    let body = ''

    if (this.modal === 'save' || this.modal === 'load') {
      const isSave = this.modal === 'save'
      title = isSave ? '保存进度' : '读取进度'
      const saves = this.loadSaves()
      const cards = [1, 2, 3, 4, 5, 6].map(slot => {
        const s = saves[slot]
        return `
          <button class="vn-slot" data-slot="${slot}" ${!isSave && !s ? 'disabled' : ''}>
            <div class="vn-slot-meta">存档 #${slot} ${s ? `· ${this.esc(s.savedAt)}` : '· 空'}</div>
            <div class="vn-slot-prev">${s ? this.esc(`${s.chapterTitle} — ${s.preview}`) : '暂无存档'}</div>
          </button>
        `
      }).join('')
      body = `<div class="vn-slots">${cards}</div>`
    } else if (this.modal === 'backlog') {
      title = `对话历史（${this.backlog.length} 条）`
      body = this.backlog.slice().reverse().map((item, idx) => `
        <div class="vn-log-row ${item.mode === 'thought' ? 'thought' : ''}">
          <div class="vn-log-head">
            <span>${this.esc(item.speaker || '旁白')}${item.mode === 'thought' ? `（心声 · ${(item.distanceMeters ?? 5.5).toFixed(1)}m）` : ''}</span>
            ${item.voice ? `<button class="vn-sysbtn" data-replay="${idx}">🔊 重播</button>` : ''}
          </div>
          <div>${this.esc(item.text)}</div>
        </div>
      `).join('') || '<div style="color:#94a3b8">暂无历史记录</div>'
    } else if (this.modal === 'settings') {
      title = '系统设置'
      body = `
        <label class="vn-set-row">
          <span>BGM 音量 (${Math.round(this.settings.bgmVolume * 100)}%)</span>
          <input type="range" min="0" max="1" step="0.05" value="${this.settings.bgmVolume}" data-set="bgmVolume" />
        </label>
        <label class="vn-set-row">
          <span>配音音量 (${Math.round(this.settings.voiceVolume * 100)}%)</span>
          <input type="range" min="0" max="1" step="0.05" value="${this.settings.voiceVolume}" data-set="voiceVolume" />
        </label>
        <label class="vn-set-row">
          <span>文字速度 (${this.settings.textSpeed}ms/字，越低越快)</span>
          <input type="range" min="5" max="70" step="5" value="${this.settings.textSpeed}" data-set="textSpeed" />
        </label>
        <div style="margin-top:8px;font-size:12px;color:#94a3b8;">
          快捷键：Space / Enter / 滚轮下滚推进 · 滚轮上滚看历史 · 右键 / H 隐藏界面 · Ctrl+S 快速存档
        </div>
      `
    } else if (this.modal === 'extra') {
      const unlocked = this.loadEndings()
      title = `鉴赏室与选章 · 已解锁结局 ${unlocked.length}/3`
      const cgGrid = CG_LIST.map(c => `
        <div class="vn-cg-thumb" data-cg="${c.id}">
          <img src="${publicUrl(`assets/cg/${c.id}.png`)}" alt="${c.label}" />
          <span>${c.label}</span>
        </div>
      `).join('')
      const chButtons = this.manifest.chapters.map(id => {
        const ch = this.chapters.get(id)!
        return `<button class="vn-chip" data-jump-ch="${id}">${this.esc(ch.title)}</button>`
      }).join('')
      const bgmButtons = BGM_LIST.map(b => `<button class="vn-chip" data-bgm="${b.id}">♪ ${b.label}</button>`).join('')
      body = `
        <div class="vn-extra-section">✦ 事件 CG 鉴赏（点击全屏）</div>
        <div class="vn-cg-grid">${cgGrid}</div>
        <div class="vn-extra-section">✦ 章节直达</div>
        <div class="vn-chip-row">${chButtons}</div>
        <div class="vn-extra-section">✦ 音乐盒试听</div>
        <div class="vn-chip-row">${bgmButtons}<button class="vn-chip" data-bgm="">■ 停止</button></div>
        <div class="vn-extra-section">✦ 资产完整性</div>
        <div><button class="vn-chip" id="open-asset-check">打开素材状态自检</button></div>
      `
    } else if (this.modal === 'assets') {
      title = '素材状态检测'
      body = '<div id="asset-list-body">正在扫描全剧素材...</div>'
    }

    const cgOverlay = this.cgPreviewUrl
      ? `<div class="vn-cg-viewer" id="vn-cg-viewer"><img src="${this.cgPreviewUrl}" alt="CG" /></div>`
      : ''

    this.modalHostEl.innerHTML = `
      <div class="vn-modal-bg" id="vn-modal-bg">
        <div class="vn-modal" id="vn-modal-card">
          <div class="vn-modal-head">
            <span>${title}</span>
            <button class="vn-sysbtn" id="vn-modal-close">关闭</button>
          </div>
          <div class="vn-modal-body">${body}</div>
        </div>
      </div>
      ${cgOverlay}
    `

    this.modalHostEl.querySelector('#vn-modal-bg')?.addEventListener('click', () => this.closeModal())
    this.modalHostEl.querySelector('#vn-modal-card')?.addEventListener('click', e => e.stopPropagation())
    this.modalHostEl.querySelector('#vn-modal-close')?.addEventListener('click', () => this.closeModal())
    this.modalHostEl.querySelector('#vn-cg-viewer')?.addEventListener('click', () => {
      this.cgPreviewUrl = null
      this.renderModal()
    })

    this.modalHostEl.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        const slot = Number(btn.dataset.slot)
        if (this.modal === 'save') this.saveToSlot(slot)
        else {
          const s = this.loadSaves()[slot]
          if (s) void this.loadFromSlot(s)
        }
      })
    })

    this.modalHostEl.querySelectorAll<HTMLButtonElement>('[data-replay]').forEach(btn => {
      btn.addEventListener('click', () => {
        const entry = this.backlog.slice().reverse()[Number(btn.dataset.replay)]
        if (entry?.voice) {
          this.audio.unlock()
          void this.audio.playVoice(entry.voice, entry.mode === 'thought')
        }
      })
    })

    this.modalHostEl.querySelectorAll<HTMLInputElement>('[data-set]').forEach(input => {
      input.addEventListener('input', () => {
        const key = input.dataset.set as keyof UserSettings
        this.settings[key] = Number(input.value)
        this.saveSettings()
        const span = input.parentElement?.querySelector('span')
        if (span) {
          if (key === 'bgmVolume') span.textContent = `BGM 音量 (${Math.round(this.settings.bgmVolume * 100)}%)`
          if (key === 'voiceVolume') span.textContent = `配音音量 (${Math.round(this.settings.voiceVolume * 100)}%)`
          if (key === 'textSpeed') span.textContent = `文字速度 (${this.settings.textSpeed}ms/字，越低越快)`
        }
      })
    })

    this.modalHostEl.querySelectorAll<HTMLElement>('[data-cg]').forEach(el => {
      el.addEventListener('click', () => {
        this.cgPreviewUrl = publicUrl(`assets/cg/${el.dataset.cg}.png`)
        this.renderModal()
      })
    })

    this.modalHostEl.querySelectorAll<HTMLButtonElement>('[data-jump-ch]').forEach(btn => {
      btn.addEventListener('click', () => {
        void this.startChapter(btn.dataset.jumpCh!, btn.dataset.jumpCh === this.manifest.chapters[0])
      })
    })

    this.modalHostEl.querySelectorAll<HTMLButtonElement>('[data-bgm]').forEach(btn => {
      btn.addEventListener('click', () => {
        this.audio.unlock()
        const id = btn.dataset.bgm || null
        this.currentBgm = id
        this.audio.setBgm(id)
      })
    })

    this.modalHostEl.querySelector('#open-asset-check')?.addEventListener('click', () => {
      this.openModal('assets')
    })

    if (this.modal === 'assets') {
      void this.populateAssetModal()
    }
  }

  private async populateAssetModal() {
    const assets = referencedAssets([...this.chapters.values()])
    const results = await Promise.all(assets.map(async asset => ({ asset, exists: Boolean(await this.resolveUrl(asset)) })))
    if (this.modal !== 'assets') return
    const done = results.filter(r => r.exists).length
    const body = this.modalHostEl.querySelector('#asset-list-body')
    if (!body) return
    body.innerHTML = `
      <div style="margin-bottom:8px;color:#86efac;font-weight:600;">总进度：${done} / ${results.length} 已就绪</div>
      ${results.slice(0, 60).map(r => `
        <div class="vn-asset-row">
          <span>[${assetLabels[r.asset.kind as AssetKind]}] ${this.esc(r.asset.id)}</span>
          <span class="${r.exists ? 'vn-ok' : 'vn-miss'}">${r.exists ? '已就绪' : '缺失'}</span>
        </div>
      `).join('')}
      ${results.length > 60 ? `<div style="font-size:12px;color:#94a3b8;margin-top:6px;">（已折叠其余 ${results.length - 60} 条语音资产，完整清单可运行 npm run check:assets）</div>` : ''}
    `
  }

  private esc(s: string) {
    return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  }
}

const app = document.querySelector<HTMLElement>('#app')
if (app) {
  const engine = new ClassicGalEngine(app)
  engine.init().catch(err => {
    app.innerHTML = `<div style="padding:32px;color:#fca5a5;font-family:monospace;">载入失败：${String(err)}</div>`
  })
}
