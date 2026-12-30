import type { Asset } from './assets'
import { findAsset } from './web-assets'

export class GameAudio {
  bgmVolume = 0.55
  voiceVolume = 0.85
  private bgm?: HTMLAudioElement
  private retiring = new Set<HTMLAudioElement>()
  private bgmFrame = 0
  private track: string | null = null
  private bgmRequest?: AbortController
  private voiceRequest?: AbortController
  private voice?: HTMLAudioElement
  private voicePlaying = false
  private context?: AudioContext
  private voiceNodes: AudioNode[] = []
  private voiceGain?: GainNode

  unlock() {
    if (!this.context && typeof AudioContext !== 'undefined') {
      try { this.context = new AudioContext() } catch { /* Native playback remains available. */ }
    }
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => {})
  }

  setVolume(bgm: number, voice: number) {
    this.bgmVolume = bgm
    this.voiceVolume = voice
    if (this.voiceGain) this.voiceGain.gain.value = voice
    else if (this.voice) this.voice.volume = voice
    if (this.bgm && !this.bgmFrame) this.bgm.volume = bgm
  }

  setBgm(id: string | null) {
    if (this.track === id) return
    this.track = id
    this.bgmRequest?.abort()
    const request = this.bgmRequest = new AbortController()
    const previous = this.bgm
    this.bgm = undefined
    cancelAnimationFrame(this.bgmFrame)
    this.bgmFrame = 0
    if (previous) this.fadeOut(previous)
    if (!id) return

    void findAsset({ kind: 'bgm', id }, request.signal).then(url => {
      if (!url || request.signal.aborted) return
      const player = new Audio(url)
      this.bgm = player
      player.loop = true
      player.volume = 0
      void player.play().catch(() => {})
      const start = performance.now()
      const fade = (now: number) => {
        const amount = Math.min(1, (now - start) / 650)
        player.volume = this.bgmVolume * amount
        this.bgmFrame = amount < 1 ? requestAnimationFrame(fade) : 0
      }
      this.bgmFrame = requestAnimationFrame(fade)
    })
  }

  private fadeOut(player: HTMLAudioElement) {
    this.retiring.add(player)
    const start = performance.now()
    const volume = player.volume
    const fade = (now: number) => {
      const fraction = Math.min(1, (now - start) / 420)
      player.volume = (1 - fraction) * Math.min(volume, this.bgmVolume)
      if (fraction < 1) requestAnimationFrame(fade)
      else {
        player.pause()
        this.retiring.delete(player)
      }
    }
    requestAnimationFrame(fade)
  }

  isVoicePlaying() {
    return this.voicePlaying
  }

  stopVoice() {
    this.voiceRequest?.abort()
    this.voice?.pause()
    this.voicePlaying = false
    for (const node of this.voiceNodes) node.disconnect()
    this.voiceNodes = []
    this.voiceGain = undefined
    this.voice = undefined
  }

  async playVoice(asset: Asset | undefined, thought: boolean, onEnded?: () => void): Promise<'played' | 'missing' | 'cancelled' | 'blocked'> {
    this.stopVoice()
    if (!asset) return 'missing'
    const request = this.voiceRequest = new AbortController()
    const url = await findAsset(asset, request.signal)
    if (request.signal.aborted) return 'cancelled'
    if (!url) return 'missing'
    const player = this.voice = new Audio(url)
    player.onended = () => {
      if (this.voice === player) {
        this.voicePlaying = false
        onEnded?.()
      }
    }
    const context = this.context
    if (thought && context?.state === 'running') {
      const source = context.createMediaElementSource(player)
      const filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = 1750
      filter.Q.value = 0.58
      const delay = context.createDelay(0.25)
      delay.delayTime.value = 0.095
      const wet = context.createGain()
      wet.gain.value = 0.17
      const output = this.voiceGain = context.createGain()
      output.gain.value = this.voiceVolume
      source.connect(filter)
      filter.connect(output)
      filter.connect(delay).connect(wet).connect(output)
      output.connect(context.destination)
      this.voiceNodes = [source, filter, delay, wet, output]
    } else {
      player.volume = this.voiceVolume
    }
    try {
      this.voicePlaying = true
      await player.play()
      return request.signal.aborted ? 'cancelled' : 'played'
    } catch {
      this.voicePlaying = false
      return request.signal.aborted ? 'cancelled' : 'blocked'
    }
  }
}
