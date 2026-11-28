---
title: animate
area: animate
globals: [animate]

---

# animate

`animate()` tweens a free value — a number, a color, a vector — into your `onUpdate`, frame by
frame: a counter, a volume, a material's color, a ring a canvas draws. An element's style (a fade,
a slide) animates with its own `animateTo` / `animateFrom`
([styling](/docs/api/ui/styling.md#animate-an-element-fade-slide-scale-animateto-animatefrom)), as do
3D / 2D nodes, lights and cameras; several targets on one clock are a [`Timeline`](/docs/api/animate/timeline.md).

- count a number up to a score or a total
- wait for an animation to finish before the next step
- fade music in or out
- fill a progress ring drawn on a canvas
- change a 3D material's color smoothly, or pulse it in a loop
- pause, resume, reverse or jump within an animation
- freeze a tween while the game is paused, or keep it running

## At a glance

```ts
const score = UIText('0').style({ fontSize: 48, color: 'white' })
const badge = UIText('').style({ fontSize: 20, color: '#ffd166' })
UIScreen(score, badge).style({ bgColor: '#101418', alignItems: 'center', justifyContent: 'center', gap: 12 }).open()

const main = async () => {
  const done = await animate({
    from: 0,
    to: 1250,
    duration: 800,                                      // MILLISECONDS
    easing: 'outCubic',                                 // default: linear
    onUpdate: (v) => { score.text = String(Math.round(v)) },
  }).finished                                           // true at the end, false if cancelled
  if (done) badge.text = 'New record!'
}
main()
```

## Options: duration, easing, keyframes, loops

```ts
animate<T extends AnimateValue>({  // AnimateOptions<T>; T = one of the value kinds below
  from: T, to: T,                  // the two ends — or `values`
  values?: T[],                    // keyframes, evenly spaced unless `times` is given
  times?: number[],                // one 0..1 offset per keyframe
  duration?: number,               // MILLISECONDS, default 225
  delay?: number,                  // ms before the value starts moving
  easing?: EasingInput,            // default 'linear' — every form in easings.md
  loop?: boolean | number,         // true = forever, n = n cycles
  loopMode?: 'ping-pong' | 'restart',  // default 'ping-pong': there and back each cycle
  clock?: 'ui' | 'game',           // default 'ui' — see the clock section
  onUpdate(value: AnimateOut<T>): void,  // the current value: a number, or a Float32Array
  onComplete?(): void,             // after the last onUpdate of a run that reached its end
}): Animation
```

`times` through `clock` mean the same in an element's `.animateTo()`; in a `Timeline`, `loop`,
`loopMode` and `clock` belong to the whole timeline.

::: note Note
`duration` and `delay` are **milliseconds** (frame `dt` is seconds; UI `.animateTo()`
durations are also ms). See [conventions](/docs/api/conventions.md#time).
:::

`easing` maps the linear progress; see [easings](/docs/api/animate/easings.md). `animate()` is the one tween whose
default is linear: the progress is yours to map, and a pre-eased one would double up with the
curve you apply. Every tween with a target (`animateTo` / `animateFrom` / `Timeline.add`) defaults
to ease-in-out instead. With keyframes, the curve applies to each segment between two keys.

- `onUpdate` gets the current value on the frames the animation plays: on the native hosts and in
  the web player only when the value moved (nothing through a `delay` or between two equal
  keyframes), on the web every frame. Write the value; don't count the calls.
- Don't count on the start value arriving: outside the web the first call comes one frame in. Set
  the start yourself when it must show at once.
- `onComplete` runs once after the last `onUpdate` of a run that reached its end — `finish()`
  counts — and never after `cancel()`.
- Give `from` and `to`, or `values`; with neither, `animate()` throws.
- `delay` is part of the animation: `duration` on the handle includes it, and with `loop` every
  cycle waits it again.
- A counted `'ping-pong'` loop ends where it started. A counted `'restart'` loop ends on the start
  value on the native hosts and in the web player, on the last value on the web — set the resting
  value in `onComplete` when it matters.

::: note Note
two `animate()` calls never take a value from each other — unlike an element's
`animateTo`, where the newest animation owns the prop. Both keep writing it: cancel the one you
replace, as the music fade below does.
:::

## Fade music in or out: `AudioPlayer.volume`

An `AudioPlayer` has no fade of its own: tween its `volume` (0..1). See [media](/docs/api/runtime/media.md).

```ts
const music = new AudioPlayer(asset('./theme.mp3'))
music.loop = true
music.volume = 0
music.play()
const fadeIn = animate({ from: 0, to: 0.8, duration: 2000, onUpdate: (v) => { music.volume = v } })

const stop = UIButton(UIText('Stop music').style({ color: 'white' })).onClick(() => {
  fadeIn.cancel()                                       // else both keep writing the volume
  animate({
    from: music.volume, to: 0, duration: 1000,
    onUpdate: (v) => { music.volume = v },
    onComplete: () => music.pause(),
  })
})
UIScreen(stop).style({ bgColor: '#101418', alignItems: 'center', justifyContent: 'center' }).open()
```

## Fill a progress ring drawn on a canvas

A [`Canvas`](/docs/api/core/canvas.md) redraws from `onUpdate`: `reset()`, draw, `update()` — the
`UIImage` showing it takes the new pixels.

```ts
const ring = new Canvas(120, 120, { pixelRatio: 2 })
const draw = (p: number) => {                           // p: 0..1 of a full turn
  ring.reset()                                          // reset() clears the state too: set it again
  ring.lineWidth = 12
  ring.lineCap = 'round'
  ring.strokeStyle = '#4f7cff'
  ring.beginPath().arc(60, 60, 48, -Math.PI / 2, -Math.PI / 2 + p * 2 * Math.PI).stroke()
  ring.update()                                         // push the new pixels to the image
}
draw(0)
UIScreen(UIImage(ring).style({ width: 120, height: 120 }))
  .style({ bgColor: '#101418', alignItems: 'center', justifyContent: 'center' }).open()

animate({ from: 0, to: 0.75, duration: 1200, easing: 'outCubic', onUpdate: draw })
```

## Change a 3D material's color smoothly

A material has no `animateTo`: tween two CSS color strings and write each frame's `[r, g, b, a]`
(0..1) to `material.color`. With `loop: true` the color pulses — there and back, forever.

```ts
const scene = new Scene()
const paint = Material.lit({ color: '#1e2230' })
scene.add(Light.sun(), Mesh.box({ material: paint, position: [0, 0, -3] }))
scene.open()

animate({
  from: '#1e2230', to: '#4f7cff', duration: 600,        // color strings → [r, g, b, a], 0..1
  loop: true,                                           // forever, there and back ('ping-pong')
  onUpdate: (c) => { paint.color = [c[0], c[1], c[2], c[3]] },
})
```

## Colors, vectors and rotations: the value kinds

Besides numbers, `animate()` tweens colors, vectors, rotations and matrices. The kind of the
values picks the interpolation, and every value of one call must be the same kind.

| value | interpolation | `onUpdate` receives |
|---|---|---|
| `number` | lerp | `number` |
| CSS color string (`'#e33'`, `'rgb(…)'`, `'red'`, …) | per channel, r g b a in 0..1 | `Float32Array` `[r, g, b, a]`, 0..1 |
| 2 numbers / `Vec2` | per component | `Float32Array(2)` |
| 3 numbers / `Vec3` | per component | `Float32Array(3)` |
| 4 numbers / `Quat` | slerp (shortest arc) | `Float32Array(4)` `[x, y, z, w]` |
| 16 numbers / `Float32Array(16)` / `Mat4` | position lerp, rotation slerp, scale lerp | `Float32Array(16)`, column-major |

::: note Note
every kind but `number` arrives as the **same `Float32Array` every frame**,
overwritten in place. Don't store the reference; copy (`[...v]`) to keep a frame's value.
:::

::: note Note
colors animate only as **strings**. A number is always a number — `0xff0000` tweens as
a plain float, not a color — and a 3- or 4-number array is a vector or a quaternion, never RGBA.
A string that is not a CSS color throws, and so do values of mixed kinds.
:::

A matrix is decomposed into position / rotation / scale when `animate()` is called and recomposed
every frame, so a rotation between the two ends never shears the way an element-wise lerp would.

## Wait until it finishes, pause, resume, reverse: the `Animation` handle {#the-animation-handle}

Every animation hands back this handle: `await a.finished` waits until it finishes before the
next step, and its methods pause, resume, reverse or jump. `animate()`, `.animateTo()` /
`.animateFrom()` and `Timeline()` all return it; times are milliseconds.

```ts
a.pause(): this           // freeze where it is
a.resume(): this          // continue; after the end or a cancel it plays again from 0
a.play(): this            // restart from 0 — the previous run's `finished` resolves false
a.cancel(): this          // stop where it is: no onComplete, `finished` resolves false
a.finish(): this          // jump to the end: onComplete runs, `finished` → true
a.seek(ms): this          // jump inside the current iteration; playing / paused unchanged
a.onFinish(fn: (done: boolean) => void): this
a.finished: Promise<boolean>  // true at the end, false when cancelled or replayed; never rejects
a.duration: number        // one iteration, ms (an animate() / animateTo() `delay` counts in it)
a.time: number            // ms into the current iteration; writable = seek
a.progress: number        // 0..1 of the whole run, loops included; writable = seek
a.rate: number            // 1 normal, 2 double speed, 0 frozen, negative backwards
a.playing: boolean
```

There is no separate stop call: `cancel()` stops where the value is, `finish()` jumps to the end —
a one-shot lands its last value.

```ts
const label = UIText('0').style({ fontSize: 40, color: 'white' })
const run = animate({
  from: 0, to: 100, duration: 5000,
  onUpdate: (v) => { label.text = String(Math.round(v)) },
})
const button = (text: string, onTap: () => void) =>
  UIButton(UIText(text).style({ color: 'white' })).style({ p: 12, bgColor: '#2a3140', borderRadius: 8 }).onClick(onTap)

UIScreen(label, UIRow(
  button('Pause', () => run.pause()),
  button('Resume', () => run.resume()),                 // after the end or a cancel: from 0 again
  button('Reverse', () => { run.rate = -run.rate }),    // plays back toward the start
  button('Halfway', () => { run.progress = 0.5 }),      // jump; a paused one shows it on resume()
).style({ gap: 8 })).style({ bgColor: '#101418', alignItems: 'center', justifyContent: 'center', gap: 24 }).open()
```

- A paused animation calls no `onUpdate` on a seek or a `progress` write; the value flows again on
  `resume()`. To scrub — a drag that sets `progress` — freeze it with `rate = 0` instead: it stays
  playing, and every seek calls `onUpdate`.
- A negative `rate` runs back to the start. The native hosts and the web player keep it there,
  unfinished; the web finishes it there (`finished` → `true`).
- `progress` spans the whole run of a counted loop. An endless loop reads `1` once its first cycle
  is over, and a `progress` write lands in that first cycle; `time` is the position in the current
  cycle.
- A **playing** animation is owned by the runtime, so a fire-and-forget `animate(…)` needs no
  reference. A **paused** one lives only while you hold its handle — drop it and the runtime frees
  the animation.

::: note Note
`finish()` on a **paused** animation lands nothing: `onComplete` never runs and
`finished` never settles. Call `resume()` first.
:::

## Keep running while the game is paused, or freeze with it: `clock` {#clocks}

An animation on `clock: 'ui'` (the default) runs on wall time and keeps running while the game is
paused — right for menus and the HUD. One on `clock: 'game'` follows `Time.scale` (slow motion) and
freezes while `Time.paused`.

```ts
const scene = new Scene()
const lamp = Material.lit({ color: '#203040' })
scene.add(Light.sun(), Mesh.box({ material: lamp, position: [0, 0, -3] }))

animate({                                               // pulses with the game, freezes with it
  from: '#203040', to: '#40a0ff', duration: 600, loop: true, clock: 'game',
  onUpdate: (c) => { lamp.color = [c[0], c[1], c[2], c[3]] },
})

const pause = UIButton(UIText('Pause').style({ color: 'white' }))
  .style({ bgColor: '#0008', borderRadius: 8, p: 12 })
  .onClick(() => { Time.paused = !Time.paused })
scene.widgets(UIWidget(pause).style({ top: 48, right: 16 }))
scene.open()
```

::: note Note
`'game'` follows [`Time`](/docs/api/core/time.md) on iOS, Android, desktop and in the web
player, once a 3D [`Scene`](/docs/api/3d/scene.md) exists — the scene hands `Time.scale` to the engine
clock. In a 2D- or UI-only app, on the web and in headless tests, a `'game'` tween runs at
wall-clock speed.
:::

## Pitfalls

```ts
const score = UIText('0')
const card = UIColumn().style({ opacity: 0 })

// ✗ duration in seconds — the tween finishes in under a frame
animate({ from: 0, to: 100, duration: 0.5, onUpdate: (v) => { score.text = String(Math.round(v)) } })
// ✓ milliseconds
animate({ from: 0, to: 100, duration: 500, onUpdate: (v) => { score.text = String(Math.round(v)) } })

// ✗ storing the vector — every entry is the same array, holding the final value
const trail: Float32Array[] = []
animate({ from: [0, 0], to: [10, 10], duration: 300, onUpdate: (v) => trail.push(v) })
// ✓ copy the frame's value
const points: number[][] = []
animate({ from: [0, 0], to: [10, 10], duration: 300, onUpdate: (v) => points.push([...v]) })

// ✗ driving a prop the target animates itself — a JS write every frame
animate({ from: 0, to: 1, duration: 300, onUpdate: (v) => { card.style.opacity = v } })
// ✓ the element tweens natively
card.animateTo({ opacity: 1, duration: 300 })
```

## See also

- [Timeline](/docs/api/animate/timeline.md) — choreography over elements, 3D / 2D nodes, lights and cameras
- [Easings](/docs/api/animate/easings.md) — curve names, `cubicBezier`, `steps`, custom functions
- [Styling](/docs/api/ui/styling.md) — `.animateTo()` / `.animateFrom()` on UI elements
- [Time](/docs/api/core/time.md) — `Time.scale` / `Time.paused`, what the `'game'` clock follows
- [Media](/docs/api/runtime/media.md) — `AudioPlayer` and its `volume`
- [Canvas](/docs/api/core/canvas.md) — drawing, `reset()` and `update()`
- [Conventions — time](/docs/api/conventions.md#time) — where the SDK uses seconds vs milliseconds
