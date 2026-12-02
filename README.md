# Ember Circuit

![make.fun bounty](https://make.fun/badge/best-racing-game-20261202-2000.svg)
![rank](https://make.fun/badge/best-racing-game-20261202-2000/ASEP9929/makefun-best-racing-game-20261202-01/rank.svg)
![reward](https://make.fun/badge/best-racing-game-20261202-2000/ASEP9929/makefun-best-racing-game-20261202-01/reward.svg)

A top-down 3-lap sprint racer built for the [best racing game bounty](https://make.fun/bounty/best-racing-game-20261202-2000) on make.fun.

## The game

You are Ember, the orange wedge, on a staggered grid with three rivals — Violet,
Teal and Crimson — each with different top speed, acceleration and nerve. Three
laps of the Ember Circuit: a long start straight, a fast kink, a hairpin that
punishes late braking, an S-bend and the sweeping Ember Bowl.

- **Corners reward braking early.** The hairpin is tight; carry too much speed
  in and you scrape the barrier or slide wide onto the grass.
- **Drift on purpose.** Steer hard at speed (or tap Space) to break the rear
  loose — you keep the slide with smoke and skid marks, at the cost of speed.
- **The field stays close.** The rivals brake early for the hairpin too and
  carry speed through the sweepers, so the race is decided on the last lap.
- **Feel:** a countdown light start, engine hum and skid noise synthesised live
  in WebAudio, a speed bar and speed lines flat out, and a minimap that shows
  the whole circuit and every car.

## How to play

Open `game/index.html` from any static server (or run `node serve.ts` and open
http://localhost:8080). No network request is made; everything is local files.

- **W / Up** — accelerate
- **S / Down** — brake
- **A D / Left Right** — steer
- **Space** — handbrake drift
- **R** — restart race, **P** — pause, **M** — mute, **Enter** — start

First across the line after 3 laps wins. Best lap and race time are shown on
the finish screen.

## Files

- `game/track.js` — circuit spline, checkpoints and lap logic
- `game/car.js` — car physics and the rival AI drivers
- `game/render.js` — canvas rendering and the HUD
- `game/audio.js` — synthesised engine, skid and music (WebAudio, no files)
- `game/input.js` — keyboard and mouse input
- `game/main.js` — game loop, race state and screenshot presets
- `main.ts` — the make.fun hand-in program (copies `game/` + `screenshots/`,
  writes `dossier.json`)

Screenshots are real renders of the game itself: the start lights, the hairpin
drift, lap 2 in the Ember Bowl, and the run to the chequered line.
