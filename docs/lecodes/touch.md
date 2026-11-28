---
title: Pointer events & gestures
area: runtime
globals: [ClickEvent, TouchStartEvent, LongPressEvent, MouseEnterEvent, trackGesture]

---

# Pointer events & gestures

Taps, clicks, long presses and drags on UI elements, 3D nodes and 2D sprites arrive as the same
events: `click`, `touchstart` (its `ev.track()` follows a drag), a button's long press and the
mouse hover; `trackGesture` follows pinch, twist and pan as one gesture. Keyboard keys, mouse
buttons and gamepads are [`Input`](/docs/api/runtime/input.md); a plain button tap is `UIButton.onClick`
([interactive elements](/docs/api/ui/interactive.md)).

- drag an element around the screen with the finger (`ev.track`)
- tap a 3D object or a 2D sprite in a scene (`addEventListener("click")`)
- know that a tap in a scene hit nothing
- press and hold an item, then drag it (`onLongPress`)
- swipe a row sideways inside a scrolling list (`claim`)
- pinch to zoom a photo, a map or a scene, twist to rotate it, pan it with one or two fingers (`trackGesture`)
- highlight a button or show a hint under the mouse cursor (`onMouseEnter`)
- read where the finger is: the screen point, the finger, the 2D world point

**Platforms:** every host; a drag's `claim` works by direction on iOS and Android only (on the web
any claim stops the scroll both ways; desktop and the web player ignore it); the hover needs a
mouse (desktop, the web, the web player), a finger never hovers.

## At a glance

```ts
let left = 40, top = 40                               // the card's place on the screen, logical px

const card = UIButton(UIText("Drag me").style({ color: "white" }))
  .style({ position: "absolute", left, top, width: 140, height: 60, bgColor: "#4f7cff", borderRadius: 12 })
  .onTouchStart(ev => {
    const fromLeft = left, fromTop = top
    const place = () => card.style({ left, top })
    ev.track({
      claim: true,                                    // the drag is ours: a scroll around it does not take it
      onMove: p => { left = fromLeft + p.clientX - ev.clientX; top = fromTop + p.clientY - ev.clientY; place() },
      onEnd: () => console.log("dropped at", left, top),
      onCancel: () => { left = fromLeft; top = fromTop; place() },   // taken away: back where it was
    })
  })

UIScreen(card).style({ bgColor: "#101114" }).open()
```

## What can be tapped: buttons, screens, 3D nodes, 2D sprites

Every surface delivers the same two events — `click` (pointer-up over the target) and
`touchstart` (pointer-down, where a drag starts) — but each becomes a target in its own way:

| Surface | How a target becomes hittable | Listen via |
|---|---|---|
| 3D `Node` | has a `Shape` aspect (a pick body) | `node.addEventListener('click' \| 'touchstart', cb)` |
| 3D `Scene` | the open scene (target = the hit node or `null`), for every pointer the UI does not [claim](#taps-on-a-hud-over-a-scene-what-the-ui-keeps) | `scene.addEventListener(…)` |
| 2D `Node2D` | has a `Shape2D` + a body to hit-test (`Physics2D`, `Trigger2D`, `CharacterController2D`) | `node.addEventListener(…)` |
| 2D `Scene2D` | `Scene2D.active` (target = the hit node or `null`), for every pointer the UI does not [claim](#taps-on-a-hud-over-a-scene-what-the-ui-keeps) | `scene.addEventListener(…)`, or `scene.pick(worldPoint)` for manual hit-tests |
| UI | `UIButton`; `UIScreen` and `UIWidget` for touch-down only | button: `.onClick` / `.onTouchStart` / `.onLongPress` / `.onMouseEnter`; screen, widget: `.onTouchStart` |

To make a card, a row or an icon tappable, wrap it in a `UIButton`: no other element has
`onClick`.

## Tap a 3D object or a sprite in a scene: `addEventListener("click")`

To know which 3D object or sprite the user tapped — to select it, open it, pick it up — listen
for `click` on the node; it is hit only with a `Shape` (3D) or a 2D body
([Scene2D § pointer events](/docs/api/2d/scene2d.md#scene-level-pointer-events)). The scene's listeners
hear every tap the UI over the scene does not claim ([below](#taps-on-a-hud-over-a-scene-what-the-ui-keeps)),
with `ev.target` the hit node or `null` when the tap hit nothing:

```ts
const scene = new Scene()
const crate = Mesh.box({ name: "crate", material: Material.lit({ color: "#4f7cff" }) })
  .aspect(Shape, {})                                   // the Shape makes the node tappable
scene.add(Light.sun(), crate)
scene.camera.position = [0, 0, 4]
scene.camera.lookAt([0, 0, 0])
scene.open()

crate.addEventListener("click", ev => console.log("tapped", ev.target.name, "at", ev.clientX, ev.clientY))
scene.addEventListener("click", ev => {
  if (ev.target === null) console.log("tapped empty space")
})
```

The hit node's own listener runs first. Every `click` then reaches the scene's listeners; a
`touchstart` reaches them only while nobody has called `ev.track()` yet — the node, or the first
scene listener, that tracks takes the gesture. A tap inside a loaded model reaches the model's
node.

::: note Note
a scene's `click` fires at every release, at the release point, whatever the track
did: on iOS, Android, desktop and the web player a drag also ends in a `click` on whatever is
under the finger; on the web a press that moved more than 10 px does not click.
:::

::: note Note
on the web the hit is the drawn mesh's box, so a node with no `Shape` is hit there too
— give it a `Shape` anyway: iOS, Android and desktop hit only shapes. In headless tests
(`lecodes render` / `lecodes test`) no 3D node is hit: the scene's listeners get `target` `null`.
:::

## Taps on a HUD over a scene: what the UI keeps

A 3D or 2D scene's [widgets](/docs/api/ui/widget.md) (`scene.widgets(hud)`) sit over it, and a pointer the
UI claims never reaches the scene — neither its nodes nor its listeners. The UI claims a pointer
that goes down on:

- an interactive node — a `UIButton`, a `UIWidget` or `UIScreen` with `onTouchStart`;
- a scrollable whose content overflows it;
- a text input, or the keyboard;
- a widget's scrim (`overlayColor`), wherever it covers.

Every other pointer is the scene's, with all its moves and its release: one beside the widgets, and
one on a part of a widget that is not interactive — its plain text, an image, its background. A
drag that starts on a button stays the button's when it leaves it; one that starts on the scene
stays the scene's when it crosses a widget. The rule is the same on every host, for 2D and 3D.

```ts
const scene = new Scene2D({ background: "#10131a" })
scene.addEventListener("click", ev => console.log("scene tap at", ev.worldX, ev.worldY))

scene.widgets(
  UIWidget(
    UIText("Tap the world").style({ color: "white" }),                          // plain text: its taps are the scene's
    UIButton(UIText("Pause").style({ color: "white" })).onClick(() => console.log("paused")),  // only "paused", no scene tap
  ).style({ top: "safe-top", left: 16, gap: 8 }),
)
scene.open()
```

To make a widget's whole box keep its taps from the scene, give it `onTouchStart` (or wrap it in a
`UIButton`); to block the scene under a dialog, give the dialog a scrim.

## Tap position and target: `ClickEvent`, `TouchStartEvent`, `LongPressEvent`

```ts
ev.type                   // "click" | "touchstart" | "longpress"
ev.clientX, ev.clientY    // pointer position in logical px (screen space)
ev.pointerId              // stable id for this finger
ev.target                 // the hit Node / Node2D (null: nothing hit, scene listeners); the element in UI
ev.worldX, ev.worldY      // 2D scenes only: the hit point in world space (undefined in 3D)
```

The three events carry the same fields; `touchstart` and `longpress` also have `track()` (below).
A 3D scene's touches are in the same logical units as the UI's on every host (points on iOS, dp on
Android, CSS px on the web) — the units of `camera.displaySize` and `camera.getRay`.

## Drag an element with the finger: `ev.track`

To drag, call `ev.track()` in a `touchstart` (or a long-press) listener: every later move of that
finger goes to the handler until it lifts. There is no drag and drop between apps or from the
desktop — a drag is always inside the app, followed this way.

```ts
ev.track({
  onMove(pos)   { },   // pos: { clientX, clientY, deltaX, deltaY }
  onEnd(pos)    { },   // finger lifted normally
  onCancel()    { },   // gesture taken away (system gesture, teardown) — always clean up here too
  claim: 'pan-y',      // see below
})
```

The [At a glance](#at-a-glance) card is the complete form: keep where the drag started, move by
`pos.clientX - ev.clientX`, put things back in `onCancel`.

::: note Note
move an element that stays where it is dropped with `left` / `top`
(`position: "absolute"`), not a `transform`: desktop, the web player and headless tests find
what a finger touches by the laid-out box, so a translated element is grabbed at its old place.
A `transform` suits what springs back when the finger lifts (the swipe below).
:::

::: note Note
`deltaX` / `deltaY` are **per-move deltas** — movement since the *previous* move —
on iOS, Android, desktop and the web player, but on the web they are measured from the
touch-down. The offset from where the finger went down, `pos.clientX - ev.clientX`, reads the
same on every host.
:::

## Swipe or drag inside a scrolling list: `claim`

A row swiped sideways in a list (swipe to delete), a slider or a joystick inside a `UIScrollable`
or a `UIVirtualizedList` competes with the list's own scroll, which can take the gesture away — the
track then gets `onCancel`. The track's `claim` says which movement is yours, so the row keeps its
sideways swipe while an up-and-down drag still scrolls the list:

```ts
claim: true         // take the pointer unconditionally (free 2D drag: joystick, canvas painting)
claim: 'pan-x'      // claim horizontal movement, let vertical start a scroll
claim: 'pan-y'      // claim vertical movement (bottom sheets)
claim: 'pan-up' | 'pan-down' | 'pan-left' | 'pan-right'   // one direction only
```

A message row that is deleted by a swipe to the left:

```ts
const row = (label: string) => {
  const el: UIButton = UIButton(UIText(label))
    .style({ height: 56, px: 16, justifyContent: "flex-start", bgColor: "white" })
    .onTouchStart(ev => {
      const slide = (dx: number) => el.style({ transform: `translate(${dx}px, 0px)` })
      ev.track({
        claim: "pan-x",                              // sideways is the row's, up and down scroll the list
        onMove: p => slide(p.clientX - ev.clientX),
        onEnd: p => { if (p.clientX - ev.clientX < -120) console.log("delete", label); slide(0) },
        onCancel: () => slide(0),
      })
    })
  return el
}

UIScreen(UIScrollable(Array.from({ length: 30 }, (_, i) => row(`Message ${i + 1}`))).style({ flex: 1 })).open()
```

::: note Note
the claim works by direction on iOS and Android. On the web any claim keeps the browser
from scrolling for the whole gesture, so a vertical drag that starts on a `pan-x` row does not
scroll the list. The desktop host and the web player ignore the claim: a drag inside a scrollable
goes to the scroll once it passes the scroll threshold, the track gets no more moves, then
`onEnd` at the release — which is why the row decides at `onEnd`, from the release point.
:::

## Pinch to zoom, twist to rotate, pan with the fingers: `trackGesture`

To zoom a photo, a map or a scene with two fingers, turn it with a twist and pan it, follow the
fingers as one gesture: `trackGesture` tracks every finger that lands on the target and reports
the change of the whole set.

```ts
const h = trackGesture(target, {   // a UIButton / UIScreen / UIWidget, a Scene / Scene2D / Node / Node2D
  claim: true,                     // default true; false | "pan-x" | "pan-y" | ... as in ev.track
  onStart(g) {},                   // the first finger landed
  onMove(g) {},                    // any finger moved
  onEnd(g) {},                     // the last finger lifted
  onCancel() {},                   // the host cancelled the gesture
})
h.remove()                         // stop following; the handle is inert afterwards

g.centerX, g.centerY               // the centroid of the fingers, logical px (screen space)
g.deltaX, g.deltaY                 // the centroid's move since the previous onMove
g.scale                            // the fingers' spread over the previous one (1 with one finger)
g.rotation                         // the twist since the previous onMove, radians, clockwise positive
g.pointers                         // fingers down (0 in onEnd)
```

Every `onMove` is an increment — the change since the previous `onMove` — so it applies to the
current offset, zoom and angle in one line, with no start state to keep. One finger is a gesture
too: a pan, with `scale` 1 and `rotation` 0. A second finger landing mid-pan, or one lifting, makes
no jump. `onStart` and `onEnd` carry the centroid with no change (`onEnd`: where the last finger
lifted). Each callback gets a fresh object: safe to keep.

A photo the fingers move, zoom and turn, anywhere on the screen:

```ts
let x = 0, y = 0, zoom = 1, angle = 0                 // the photo's offset (px), zoom and turn (radians)

const photo = UIImage("https://example.com/photos/harbor.jpg")
  .style({ width: 280, height: 200, borderRadius: 16, objectFit: "cover" })
const screen = UIScreen(photo).style({ bgColor: "black", alignItems: "center", justifyContent: "center" })

trackGesture(screen, {                                // a finger anywhere on the screen joins
  onMove(g) {
    x += g.deltaX; y += g.deltaY                       // the fingers moved together: pan
    zoom = Math.min(4, Math.max(0.5, zoom * g.scale))  // spread apart or pinched: zoom
    angle += g.rotation                                // twisted: turn
    photo.style({ transform: `translate(${x}px, ${y}px) rotate(${angle}rad) scale(${zoom})` })
  },
})

screen.open()
```

::: note Note
a cancel of any finger (a system gesture; a scroll that took it, with `claim: false`)
ends the whole gesture: `onCancel` once and no `onEnd`; the fingers still down are ignored, and
the next touch after they all lifted starts a new gesture.
:::

::: note Note
only fingers that land on the target join — on a UI element, a finger beside it is not
part of the gesture; give the gesture the screen to take fingers anywhere. A pinch or a twist
needs a touch screen: a mouse is one pointer, so with a mouse the gesture is a one-finger pan.
:::

::: note Note
a UI element's touch listener cannot be taken off: after `remove()` the gesture's stays
on a `UIButton`, `UIScreen` or `UIWidget` and ignores every touch. On a scene or a node,
`remove()` takes it off.
:::

## Press and hold, then drag: `onLongPress`

`UIButton.onLongPress` fires when a finger is held still on the button for 0.5 s (Android: the
system's long-press timeout). A handled long press swallows the click that would follow the
release, so a tap and a hold do different things on one button. Its `LongPressEvent` can
`track()` like a `touchstart`, so a hold flows straight into a drag:

```ts
let left = 40, top = 40

const tile = UIButton(UIText("Hold, then drag").style({ color: "white" }))
  .style({ position: "absolute", left, top, width: 160, height: 60, bgColor: "#2a9d8f", borderRadius: 12,
           $pressed: { opacity: 0.7 } })
  .onClick(() => console.log("opened"))                // a short tap
  .onLongPress(ev => {                                  // held: no click follows
    console.log("picked up")
    device.vibrate("medium")
    const fromLeft = left, fromTop = top
    const place = () => tile.style({ left, top })
    ev.track({
      claim: true,
      onMove: p => { left = fromLeft + p.clientX - ev.clientX; top = fromTop + p.clientY - ev.clientY; place() },
      onEnd: () => console.log("moved to", left, top),
      onCancel: () => { left = fromLeft; top = fromTop; place() },
    })
  })

UIScreen(tile).open()
```

## Mouse hover: `onMouseEnter`

`UIButton.onMouseEnter` fires when a mouse cursor with no button down enters the button (desktop,
the web, the web player; a finger never hovers). Its `MouseEnterEvent` carries `type`
(`"mouseenter"`), `clientX`, `clientY`, `target` — no `pointerId`, a cursor is one. There is no
leave event: the hover is one span, and `ev.track({ onMove?, onEnd?, onCancel? })` follows it —
`onMove` while the cursor moves inside (delivered only when present), `onEnd` when it leaves (the
last position), `onCancel` when the element went away underneath. No `claim`: a hover competes with
nothing. The highlight itself is the reserved `$hovered` class ([style classes](/docs/api/ui/classes.md)),
which needs no listener; the query is `isHovered`.

```ts
const hint = signal("")

const save = UIButton(UIText("Save").style({ color: "white" }))
  .style({ height: 44, px: 20, bgColor: "#4f7cff", borderRadius: 8, $hovered: { bgColor: "#6b93ff" } })
  .onClick(() => console.log("saved"))
  .onMouseEnter(ev => {
    hint.value = "Saves the draft"
    ev.track({ onEnd: () => { hint.value = "" } })      // the cursor left the button
  })

UIScreen(UIColumn(save, UIText(() => hint.value).style({ color: "#888" })).style({ gap: 8, padding: 40 })).open()
```

## Pitfalls

```ts
// ✗ reading deltaX as the distance dragged — on iOS, Android and desktop it is one move's step
onMove: p => knob.style({ transform: `translate(${p.deltaX}px, 0)` })   // jitters near zero
// ✓ the offset from the touch-down, the same on every host
onMove: p => knob.style({ transform: `translate(${p.clientX - ev.clientX}px, 0)` })

// ✗ cleanup only in onEnd — a claimed system gesture skips it
ev.track({ onEnd: stop })
// ✓ onCancel fires instead of onEnd when the gesture is taken away
ev.track({ onEnd: stop, onCancel: stop })
```

A button dragged from its `onTouchStart` that also has `onClick` clicks at the end of every drag
released over it — on every host but the web, where a press that moved more than 10 px does not
click. For an item that opens on a tap and moves on a drag, drag it from `onLongPress`: the hold
swallows the click.

## See also

- [2D physics & picking](/docs/api/2d/physics2d.md) — what makes a `Node2D` hittable
- [3D physics & shapes](/docs/api/3d/physics.md) — pick bodies on 3D nodes
- [UI interactive elements](/docs/api/ui/interactive.md) — `UIButton.onClick`, press feedback
- [Input](/docs/api/runtime/input.md) — keyboard, mouse buttons, gamepads
