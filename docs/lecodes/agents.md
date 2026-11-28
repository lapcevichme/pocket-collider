---
title: Driving lecodes as a coding agent
summary: Read FIRST if you run the lecodes CLI yourself — how to look at what you built (render) and prove it (test), running without a terminal, which commands need a login or an --entry, and the editors (design board, 3D scene editor) that expose MCP tools.
---

# Driving `lecodes` as a coding agent

The rules of the CLI that a list of commands does not show. The list itself — every command, flag
and example — is the [command reference](https://le.codes/docs/api/cli/commands.md), generated from the code; on a machine with
the CLI, `lecodes --help` and `lecodes <command> [<subcommand>] --help` print the same thing and are
the authority on flags.

## Ground rules

- **stdout is the RESULT, stderr is diagnostics.** `lecodes render` prints JSON on stdout,
  `lecodes compile` prints the bundle; progress, notes and warnings go to stderr. Pipe or `-o <file>`
  the result and still read the warnings.
- **A failure is a non-zero exit code** with a one-line message (no stack). A misspelt command
  suggests the nearest one. Colours are off when stdout is not a terminal or `NO_COLOR` is set.
- **No terminal? Pass `--yes`.** `render`, `test`, `design`, `scene`, `thumbs` and `assets` load
  optional packages (`lecodes-renderer`, `@napi-rs/canvas` for PNG, `lecodes-design`,
  `lecodes-3d-editor`, `lecodes-assets`) and install them into `~/.lecodes/peers` on first use. An
  interactive terminal is asked; a non-interactive run fails with the exact manual command unless
  `--yes` / `-y` or `LECODES_YES=1` is set. `link`, `push` and the `pn` commands take `--yes` for
  their own confirmations. `publish` and `releases use` never take a yes for deleting production
  data: a schema change that does fails without a terminal until `--allow-destructive` is passed.
- **`--no-open`** on `design` and `scene` keeps them from opening a browser you cannot see.

## The loop: write → look → prove

```
lecodes render                         # what the UI IS: semantic JSON (structure, text, names, values)
lecodes render --png shot.png          # pixels, when layout or colour is the question
lecodes render --png card.png --clip card   # one component: a node `name` or x,y,w,h
lecodes render src/screens/cart.ts     # ONE screen module, without booting the app
lecodes render --script flow.json      # drive it: tap / type / scroll / key / frames, snapshots between
lecodes test                           # tests/*.flow.json + flows derived from the design graph
lecodes test --json                    # the same, as a machine-readable report on stdout
```

Read the JSON before asking for a PNG: it answers "is the button there, what does it say, is it
disabled" without an image. Name the nodes you will assert on (`.style({ name: 'cart' })`).

A flow is a step list with semantic expectations; `expect.log` matches a console line, so a game
asserts on what it logs (`[evt] shot`). Headless time is deterministic — fixed 1/60 steps, real
physics, no pixels for 3D:

- **3D pixels and the native engine need `--desktop`**: `lecodes render --desktop --png shot.png`,
  `lecodes render --desktop --view iso --png iso.png` (an inspection camera over the whole scene,
  the app's own camera untouched), `lecodes test --desktop` (coordinates and `expect.log` only).
- **Run it for a person**: `lecodes dev` (LAN hot reload + QR for a phone), `lecodes dev --web` (the
  same project in a browser), `lecodes desktop run`, `lecodes dev --android --time 12 --png phone.png`
  (a USB phone over adb: logs, a screenshot, exit 1 on a crash).

Run `lecodes test` before calling anything done.

## Project, entry, configuration

- A project root is the directory with `app.json` or `.lecodes/`. `lecodes init` makes a LOCAL one —
  no account needed for `dev`, `render`, `test`, `compile`, `desktop run`.
- **`--entry <file>`** picks the entry point on `compile`, `dev`, `render`, `test`, `desktop run`,
  `desktop build`, `navmesh bake`, `lightmap bake` and `app build desktop` (default `main.ts`).
  Without it the entry is the file nothing imports; when several files qualify and none is
  `main.ts`, `render` and `test` stop with an error naming them (`compile` / `dev` only warn), so a
  stray unimported `.ts` never runs as the app by mistake.
  `asset()` calls are collected from the entry's import graph: an entry ships only what it imports,
  and a missing `asset()` file is a compile error.
- **`.env` next to `app.json`** holds the CLI's knobs — `LECODES_*` and `CREATOR_*` keys only, a
  variable already set in the shell wins, `./relative` values resolve against the file, and it is
  never pushed. Set things there, not in the terminal session.
- **The le.codes server** is behind `create`, `clone`, `link`, `status`, `diff`, `pull`, `push`,
  `publish`, `releases`: they need `lecodes login` once (`lecodes login --token <pat>` or
  `LECODES_TOKEN` without a browser).
- `lecodes update` refreshes everything a project depends on — the desktop host, the shader
  compiler, compiled shaders, the IDE types in `.lecodes/types/`. Never commit `.lecodes/`.

## Editors you can drive (MCP)

Both editors are local servers with a browser UI for the person and an **MCP server for you**,
registered in the project's `.mcp.json` so Claude Code finds it. The person watches and edits the
same files you do; the tools below are how you see what they see.

### `lecodes design` — the screen-design board

`lecodes design init` scaffolds `design/` (one file per screen in `screens/<id>.ts`, shared tokens
and components in `shared/`, `meta.json` = the board: positions, edges, roles, groups; `spec.md` =
the narrative) and registers the MCP server. `lecodes design --no-open` serves it.

| Tool | Use it to |
|---|---|
| `design_state` | read the board: screens with their states, edges, groups |
| `board_activity` | see what the person just did on the canvas — call it at the start of a turn |
| `check_screens` | compile screens and get ok / error / warnings — the fast loop after an edit batch |
| `render_screen` | get a screen's laid-out JSON and / or a PNG, inline |
| `check_concept` | check `spec.md` against the board: broken `[[screen-id]]` links, untagged roles |
| `arrange_screens` | auto-layout the board into `meta.json` |
| `design_comments`, `comment_add`, `comment_reply`, `resolve_comment` | work the review threads pinned to screens and elements |

Without the server: `lecodes design snapshot` writes each screen's JSON / PNG under `.snapshots/`,
and `lecodes design check` is the terminal twin of `check_concept` (broken edges, missing screens,
dangling spec links — a non-zero exit on hard warnings).
`lecodes test` derives flows from the board's activator edges, so the built app is checked against
the designed navigation.

### `lecodes scene [path]` — the 3D scene editor

Edits `.scene.ts` files (`defineScene` data: tree, inspector, gizmo) in a project or any folder;
registers its MCP server unless `--no-mcp`.

| Tool | Use it to |
|---|---|
| `scene_state` | list the scene files, the models, and the project's aspect classes with their field hints |
| `scene_query` | read a scene's node tree with COMPUTED world positions — by rectangle or by path |
| `scene_edit` | apply structured node operations to a scene file — the alternative to hand-editing a large one; compile-checked, all-or-nothing |
| `check_scene` | compile scenes and get ok / error per file |

A `.scene.ts` file is the editor's and the importers' to rewrite: keep logic out of it, place
behaviour with `use(Aspect, props)`.

## Content tools

- `lecodes assets convert | probe | doctor | retarget` — FBX → GLB, inspect a model, fix scale /
  textures / KTX2 / bone count, move clips between skeletons.
- `lecodes navmesh bake`, `lecodes lightmap bake` — per entry; the bots stand still without a navmesh.
- `lecodes shaders` — list / compile the project's `.mat` shaders locally (`shaders update` after
  an engine upgrade).
- `lecodes thumbs` — asset thumbnails for the scene editor, rendered without a browser.
- `lecodes app build desktop | ios | android` — the shippable app; `--probe` renders the staged
  desktop build to a PNG, the proof that what ships boots.
