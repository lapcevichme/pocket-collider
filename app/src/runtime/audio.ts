// Static 5 + 1 AudioPlayer pool for Pocket Collider (Android-safe, no game audio mixer).
// 5 SFX players with 130ms per-channel cooldown + 1 dedicated looping ambient player.

import { PHYSICS_CONSTANTS, STORAGE_KEYS } from '../domain/constants'

export type SfxName = 'clink' | 'charge' | 'discover' | 'boom' | 'vortex'

export interface AudioSettings {
  sound: boolean
  haptics: boolean
}

const DEFAULT_SETTINGS: AudioSettings = {
  sound: true,
  haptics: true,
}

export class AudioManager {
  private readonly sfxPlayers: Record<SfxName, AudioPlayer>
  private readonly lastPlayedMs: Record<SfxName, number> = {
    clink: 0,
    charge: 0,
    discover: 0,
    boom: 0,
    vortex: 0,
  }
  private readonly ambientPlayer: AudioPlayer
  private settings: AudioSettings
  private appPaused = false

  constructor() {
    this.settings = this.loadSettings()

    // Static string literals are required for the LeCodes asset() bundler macro (relative to this file).
    this.sfxPlayers = {
      clink: new AudioPlayer(asset('../../assets/audio/clink.mp3')),
      charge: new AudioPlayer(asset('../../assets/audio/charge.mp3')),
      discover: new AudioPlayer(asset('../../assets/audio/discover.mp3')),
      boom: new AudioPlayer(asset('../../assets/audio/boom.mp3')),
      vortex: new AudioPlayer(asset('../../assets/audio/vortex.mp3')),
    }

    this.sfxPlayers.clink.volume = 0.55
    this.sfxPlayers.charge.volume = 0.65
    this.sfxPlayers.discover.volume = 0.8
    this.sfxPlayers.boom.volume = 0.85
    this.sfxPlayers.vortex.volume = 0.72

    this.ambientPlayer = new AudioPlayer(asset('../../assets/audio/ambient.mp3'))
    this.ambientPlayer.loop = true
    this.ambientPlayer.volume = 0.28
  }

  private loadSettings(): AudioSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS)
      if (!raw) return { ...DEFAULT_SETTINGS }
      const parsed = JSON.parse(raw) as Partial<AudioSettings>
      return {
        sound: typeof parsed.sound === 'boolean' ? parsed.sound : true,
        haptics: typeof parsed.haptics === 'boolean' ? parsed.haptics : true,
      }
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(this.settings))
    } catch {
      // Ignore storage errors
    }
  }

  isSoundEnabled(): boolean {
    return this.settings.sound
  }

  isHapticsEnabled(): boolean {
    return this.settings.haptics
  }

  toggleSound(): boolean {
    this.settings.sound = !this.settings.sound
    this.saveSettings()
    if (this.settings.sound && !this.appPaused) {
      this.startAmbient()
    } else {
      this.pauseAmbient()
    }
    return this.settings.sound
  }

  startAmbient(): void {
    if (!this.settings.sound || this.appPaused) return
    try {
      if (!this.ambientPlayer.playing) {
        this.ambientPlayer.play()
      }
    } catch {
      // Ignore on unsupported/headless hosts
    }
  }

  pauseAmbient(): void {
    try {
      if (this.ambientPlayer.playing) {
        this.ambientPlayer.pause()
      }
    } catch {
      // Ignore
    }
  }

  onAppPause(): void {
    this.appPaused = true
    this.pauseAmbient()
  }

  onAppResume(): void {
    this.appPaused = false
    this.startAmbient()
  }

  playSfx(name: SfxName): void {
    if (!this.settings.sound || this.appPaused) return
    const now = Date.now()
    if (now - this.lastPlayedMs[name] < PHYSICS_CONSTANTS.SFX_COOLDOWN_MS) {
      return
    }
    this.lastPlayedMs[name] = now
    const player = this.sfxPlayers[name]
    try {
      player.time = 0
      player.play()
    } catch {
      // Ignore on headless/unsupported hosts
    }
  }
}
