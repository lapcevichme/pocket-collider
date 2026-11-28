---
title: Node2D
area: 2d
globals: [Node2D]

---

# Node2D

The base 2D scene node — a transform that draws nothing. [`Sprite`](/docs/api/2d/sprite.md) (an image),
[`Text2D`](/docs/api/2d/text2d.md) (text), [`Path2D`](/docs/api/2d/path2d.md) (lines and shapes) and
[`Tilemap`](/docs/api/2d/tilemap.md) extend it, so everything here works on them too. A bare `Node2D` is a
grouping parent, a marker or spawn point, or an invisible physics / trigger object.

- move, rotate or scale a sprite
- draw a node in front of or behind others, or hide it
- group sprites so they move together (parent and children)
- convert a point between a node's local space and the world
- tween a node to a new position, rotation or scale
- move a node that has a physics body without fighting the physics
- react to taps, collisions and finished animations on a node
- remove a node and its children for good

**Platforms:** iOS, Android, desktop, the web (Web Lite), the web player, the le.codes viewer app;
not in a `3d` / `core` engine variant of an app built with `lecodes app`, where `new Node2D()`
throws. Headless tests move nodes but draw nothing.

## At a glance

```ts
async function main() {
  const scene = new Scene2D()
  const wheel = await Texture2D.load(asset('./wheel.png'))

  const door = new Node2D()
    .aspect(Shape2D, { box: [16, 32] })
    .aspect(Trigger2D)
  door.position = [320, 64]
  door.addEventListener('enter', other => console.log('entered by', other.name))

  const cart = new Node2D()
  const wheelA = new Sprite({ texture: wheel, position: [-10, 0] })
  const wheelB = new Sprite({ texture: wheel, position: [10, 0] })
  cart.add(wheelA, wheelB)                  // children move with the cart
  cart.x += 40
  scene.add(door, cart)                     // the cart brings its wheels: a scene draws subtrees
  scene.open()
}
main()
```

## Move, rotate and scale a node: position, rotation, scale, draw order

Position, rotation and scale are local to the parent, **Y-up**; 1 unit = 1 logical px at camera
zoom 1. `renderPriority` / `z` set the draw order (with the scene's `ySort`, see
[which draws on top](/docs/api/2d/scene2d.md#draw-order)), `visible` hides the node and everything under it.
See [conventions](/docs/api/conventions.md).

```ts
node.x, node.y                     // single-axis setters
node.position = [120, 64]          // Vec2Like; getter returns a fresh Vec2
node.rotation = 45                 // degrees, CCW
node.scale = 2                     // number (uniform) or Vec2Like
node.renderPriority = 6            // coarse draw order 0..7 (default 4); higher draws on top
node.z = 5                         // order within one renderPriority (higher = on top); default 0
node.visible = false               // hides the node and its whole subtree
node.name = 'door'                 // optional plain-JS label (scene files stamp their node keys here)
node.id                            // native entity id (readonly; 0 once destroyed)
```

::: note Note
`position` and `scale` getters return **fresh copies**. The direct spelling
`node.position.x = 3` is compiled to `node.x = 3` and works; a copy you stored first is still a copy
(`const p = node.position; p.x = 3` is a silent no-op). See
[math value semantics](/docs/api/conventions.md#math-value-semantics).
:::

::: note Note
an explicit `Shape2D` (`box`, `circle`, …) ignores `scale` — a scaled-up sprite keeps
the collider you declared. Only the auto shape `Shape2D {}` measures `size × scale`, once, when
the collider is built. See [2D physics](/docs/api/2d/physics2d.md).
:::

## Tween a sprite or node to a new position, rotation or scale: `animateTo` {#animating-the-transform}

Slide, spin or grow a sprite (or any node) over time: `animateTo` tweens from the current values,
`animateFrom` from the given ones back to the current ones.

```ts
node.animateTo({ x?, y?, position?, rotation?, scale?, duration?, delay?, easing?, loop?, clock? }): Animation
node.animateFrom({ ...the same }): Animation    // from the given values to the current ones
```

`duration` / `delay` are milliseconds (default 225 ms, `ease-in-out`); `rotation` is degrees; an
array of values is a keyframe list (for `position` / `scale`, an array of vectors). It returns the
[`Animation` handle](/docs/api/animate/animate.md#the-animation-handle) (`pause`, `resume`, `cancel`,
`finished`, …); a [`Sprite`](/docs/api/2d/sprite.md) adds `opacity` and `color` — see
[what each target animates](/docs/api/animate/timeline.md#what-each-target-animates).

```ts
async function main() {
  const scene = new Scene2D()
  const tex = await Texture2D.load(asset('./coin.png'))
  const coin = new Sprite({ texture: tex, position: [0, -100] })
  scene.add(coin)
  scene.open()
  // rises to the center while spinning once; await .finished to chain the next step
  await coin.animateTo({ y: 0, rotation: 360, duration: 600, easing: 'outBack' }).finished
  coin.animateTo({ scale: 1.5, duration: 200 })
}
main()
```

::: note Note
node tweens default to the `'game'` clock, but that clock follows `Time.scale` /
`Time.paused` only once a 3D `Scene` exists — in a 2D-only app a node tween keeps running while
the game is paused (see [clocks](/docs/api/animate/animate.md#clocks)).
:::

::: note Note
a tween writes the drawn transform only — it never reaches a physics body or a
character. A tweened node with a body leaves its collider behind; place bodies with `position`.
:::

## Group sprites so they move together: parent and children, `add` / `setParent` {#hierarchy}

Put sprites under a parent node and they move, turn and scale with it: a child's transform is
relative to its parent.

```ts
node.parent                              // Node2D | null (settable — sugar for setParent)
node.children                            // readonly Node2D[]
node.add(...children: Node2D[]): this    // attach (each keeps its world transform)
node.remove(child: Node2D): this         // detach a direct child → root, keeping world transform
node.setParent(parent: Node2D | null, keepWorld = true): this
```

`setParent` with `keepWorld: true` (the default) recomputes the local transform so nothing moves
on screen; pass `false` to keep the local values and snap to the new parent's frame. Self and
descendant parents are rejected (no cycles).

::: note Note
a child goes where its parent is: parented under a node in a scene, it
[joins that scene](/docs/api/2d/scene2d.md#nodes) and draws; under a node in no scene, it leaves it; detached
(`setParent(null)`, `remove`), it stays in its scene as a root. A hidden parent hides it. And
`parent` reads `null` while the parent is a loose root (not yet in a scene or under another node).
:::

## A child's place in the world: `worldPosition`, `worldToLocal`, `localToWorld`

A child's `position` is relative to its parent; these give its place in the world and convert a
point between the world and the node's own space. A screen point (a tap) goes through the camera:
[`screenToWorld`](/docs/api/2d/camera2d.md).

```ts
node.worldPosition                    // Vec2 — composes all ancestors
node.worldToLocal(p: Vec2Like): Vec2  // world point → this node's local space
node.localToWorld(p: Vec2Like): Vec2  // and back
```

## Move a node that has a physics body

Once a node has a `dynamic` or `kinematic` [`Physics2D`](/docs/api/2d/physics2d.md) body — or a
[`CharacterController2D`](/docs/api/2d/physics2d.md#charactercontroller2d) — the native step owns its transform.
*Reading* `node.position` / `worldPosition` is always correct: the node re-syncs from native
automatically. Do **not** write `node.position` per frame; drive a dynamic body with `velocity` /
`applyImpulse` and a character with `move()`.

A `position` or `rotation` write **is** routed to whatever owns the node — a body, a sensor or a
character — so it teleports the collider with it. That is how a kinematic body is placed, and it is
what replaced the old `physics.moveTo` / `trigger.moveTo`.

::: note Note
only a DIRECT write is routed. A body or sensor parented to a node that moves does not
follow it — keep them on root nodes and write their own transform.
:::

## Taps, collisions and clip events on a node: `addEventListener`

```ts
node.addEventListener(channel, callback)
node.removeEventListener(channel, callback)
```

| Channel | Fires when | Callback arguments |
|---|---|---|
| `click` | pointer-up over this node's physics shape | `ClickEvent` |
| `touchstart` | pointer-down on its shape — `ev.track()` for drags | `TouchStartEvent` |
| `enter` / `exit` | a physics contact / sensor overlap began / ended | the other `Node2D`, a contact `{ point, normal, speed }` |
| `loopReached` | a looping [`SpriteAnimation`](/docs/api/2d/sprite-animation.md) clip wrapped around | clip name (string) |
| `completed` | a non-looping clip finished | clip name (string) |

`click` / `touchstart` require the node to be hittable: a `Shape2D` plus a `Physics2D`,
`Trigger2D` or `CharacterController2D`. See [pointer events & gestures](/docs/api/runtime/touch.md) and
[2D physics picking](/docs/api/2d/physics2d.md#pointer-picking); the contact argument is described under
[`enter` / `exit` events](/docs/api/2d/physics2d.md#enter-exit-events).

## Remove a node and its children for good: `destroy`

```ts
node.destroy(): void
```

Frees the native entity **and its whole subtree** — children go with the parent, as in the 3D and
UI trees (detach a child first with `setParent(null)` to keep it). Every aspect in the subtree
detaches first, so bodies are released. A node you never added to a scene and stop referencing is
freed by itself. Afterwards `node.id` reads `0` and writes no longer reach the engine.

## Pitfalls

```ts
// ✗ mutating a STORED transform copy
const p = node.position; p.x = 3
// ✓ single-axis setter, or assign a whole value (node.position.x = 3 compiles to node.x = 3)
node.x = 3

// ✗ fighting the physics step — a dynamic body's transform written every frame
crate.y += 2                          // in an update(dt)
// ✓ drive the body instead
crate.physics.velocity = [0, 120]
```

## See also

- [Scene2D](/docs/api/2d/scene2d.md) — adding nodes, draw order, Y-sort
- [Sprite](/docs/api/2d/sprite.md) — the textured node
- [2D physics](/docs/api/2d/physics2d.md) — `Shape2D`, bodies, triggers, `enter`/`exit`
- [Pointer events & gestures](/docs/api/runtime/touch.md) — `click`, `touchstart`, drags
- [Conventions](/docs/api/conventions.md) — units, value semantics, lifecycle
