# F1 Racing Game — Development Notes

Status: **v0.7.0 — bots, 4 circuits, pit stops, crashes, lobby, mods, championship, spectating, online multiplayer (room codes).**

## Run it

```
npm install        # dev dependencies only (esbuild, typescript, tsx, playwright-core)
npm start          # http://localhost:8083  (bundles on each request)
npm run build      # typecheck + production bundle in dist/
npm run preview    # serve dist/ on 8083
npm test           # 130 unit tests (incl. room server + real WebSocket relay)
npm run e2e        # drives real Chrome (needs a Chrome/Chromium that Playwright can find)
npm run e2e:mp     # two Chrome windows: room code, shared mods, synced start, remote cars, finish
```

## IMPORTANT deviation from the master prompt

The spec asks for Three.js, Vite and Rapier. The build environment had no network access, so none of
them could be installed or tested. Rather than ship untested code, this version uses:

- **Rendering:** a small dependency-free WebGL2 renderer (`src/engine/`) instead of Three.js.
- **Build/dev server:** esbuild + a tiny Node server (`scripts/`) instead of Vite. `npm start` serves on port 8083.
- **Physics:** the custom vehicle model (`src/physics/`) plus a custom wall-collision resolver. Rapier is not used.

The simulation (`src/physics`, `src/tracks`, `src/input`, `src/vehicles`, `src/cameras`, `src/core`) has no DOM or
renderer imports, so a Three.js port only has to replace `src/engine`, `src/world` and `src/game/game.ts`.

## v0.3 changes

- **Grip:** tyre peak friction raised ~45% (mu 2.55 front / 2.7 rear); brakes strengthened to match (about 5 g at speed).
- **Speed loss:** tyres lose up to 25% grip at 100 m/s (`tireModel.speedLoss`, grows with speed^1.5), so high-speed corners get loose.
- **Wear over time:** per-wheel wear (HUD shows 4 tyre bars). Slow with time, ~4x faster when sliding; a fully worn tyre has 40% less grip.
- **Durability:** wall impacts take durability by impact energy (`src/physics/damage.ts`). Front/rear hits damage the wings (less downforce), corners (less grip, steering pull) and, for hard hits, the engine (less power). At 0% the car is wrecked; press R to respawn and repair.
- **Lobby:** mode (Realistic/Crazy), laps (0 = practice), driver name, circuit/bots (coming) and 10 mods (`src/game/config.ts`). Esc returns to the lobby during a session. `?autostart` skips the lobby (used by e2e).
- Crazy mode = turbo + mega downforce + super grip + nitro (hold Shift) + reduced damage.

## v0.4 changes

- **Bots:** `src/ai/botDriver.ts`. Pedals and steering only (no state changes): looks ahead along the circuit, brakes for curvature using the current tyre condition, overtakes slower cars, never reverses, pits when tyres/damage are bad. Three skill levels. Lobby: 0–11 bots.
- **Race:** `src/game/race.ts` is a renderer-free simulation of a whole session (grid, 4 s countdown with cars held by a parking brake, laps, positions, finish, retirements, pit stops). Unit tests run complete races headless.
- **Circuits:** Prototype, Speedbowl (fast tri-oval), Alpine Pass (38 m elevation, hairpins), Harbour Run (narrow, close barriers). All original layouts. `tests/circuits.test.ts` checks closure, minimum radius, no self-overlap and a straight start/finish.
- **Pit lane:** asphalt strip beside the start straight with 12 boxes (yellow) and garages where there is room. Stop in any box: tyres are replaced (2.4 s) and damage repaired (more damage = longer). Pit speed limit 80 km/h is shown as a warning, not enforced.
- **Crash physics:** car-to-car rigid-body collisions (`src/physics/carCollision.ts`: SAT contact, mass and yaw-inertia impulse, friction) with damage to both cars. The "Ghost cars" mod turns them off. Wrecked bots retire and stay on track as obstacles.
- **HUD:** timing tower, lap/position/lap-time strip, countdown lights, pit-stop timer, results table.
- **Mods** (lobby): super grip, slippery track, turbo, mega downforce, fast/no tyre wear, fragile/unbreakable, nitro, ghost cars. Crazy mode bundles turbo + downforce + grip + nitro.

## v0.5: spectating

- After the player takes the flag, an autopilot cruises the player's car and the camera follows the next car to finish (auto), the driving HUD is hidden and the timing tower stays. Left/Right/Tab switch car, Space returns to auto-follow, 1-4 change camera, Enter opens the results (they also open automatically 2.5 s after the last car finishes).

## v0.6: championship mode

- Lobby "Series" slider (2-8 races) + "Race laps". Starts with a free practice (no bots, no countdown) on the selected circuit; press Enter to start that round's race with your bots; after the results (race table plus championship table, F1 points 25-18-15-12-10-8-6-4-2-1) the button goes to the next circuit's practice. The last round shows final standings. Esc leaves the series. Logic: `src/game/series.ts` (pure, unit-tested); flow: `Game.startSeries/startSeriesPractice/startSeriesRace/resultsClosed`.
- Each practice/race is a fresh `Race`, so tyres and damage reset every session. Standings are kept in memory only (no save between page loads).

## v0.7: online multiplayer (2-4 players, room codes)

**How to play:** the host runs `npm start` (or `npm run preview` for the built game); the relay is part of that server at `ws://<host>:8083/ws`. Player 1 opens the lobby and presses *Create room*; the lobby shows a 5-letter code. Other players open the same address (`http://<host-ip>:8083`, same network or a forwarded port), type the code and press *Join*. Only the host can change the mode, circuit, laps and mods and press Start; guests see the same settings live (their controls are locked). Bots (0-6) work online too (below). The *Series* slider (2-8 races) also works online (below).

**Mods are identical for everyone** by construction, in three layers: (1) the server holds the one room config and sanitises it (`sanitizeConfig`); guests cannot change it; (2) every player is sent the same config in the `start` message; (3) after applying it each client reports a fingerprint of what it *actually applied* (circuit, laps, effective mods, and the real grip/power/downforce/wear/damage scales on the car, `appliedHash`). The server releases the countdown (`ready`) only if all fingerprints match, otherwise it cancels (`abort`).

**Architecture**
- `scripts/rooms.mjs`: room logic, no sockets (create/join/config/start/applied/state/lobby/leave; host hand-over; max 4; version check).
- `scripts/relay.mjs`: dependency-free WebSocket (RFC 6455) endpoint attached to the dev server by `attachRelay(server)`.
- `src/net/protocol.ts` / `client.ts`: message types and a thin WebSocket client.
- `Race` has an optional `NetSetup`: each player index is a grid slot, other players' cars are *remote puppets* (`Racer.remote`).
- Each client simulates **only its own car** and sends its state ~30 Hz (pose, velocity, damage, lap progress, finish time). Puppets are dead-reckoned from the last message and eased towards it.
- Collisions: each client resolves contact between its own car and a puppet, applying impulse and damage to its own car only (the puppet is restored). The other client does the same from its side, so both cars react.
- A race starts frozen ("WAITING FOR PLAYERS"); the countdown begins at `ready`. Leaving to the lobby (Esc) or disconnecting retires that car for the others, so the race can still end. After the results everyone returns to the same room.

**Online championship:** the host sets *Series* and *Start series*. Each practice and race is one server `start` (the host may start the next session while one is still open; the server accepts `session {circuit, laps}` from the host only and validates it). Every client keeps its own identical `Series` from the sessions it receives and records the race result itself, so the championship tables match (checked in e2e). Host Enter in practice starts the race for everybody; after each race only the host's button moves on (guests see "WAITING FOR HOST"). The final results button, Esc or a disconnect-free leave by any player ends the series for everybody (`seriesEnd`). Nobody can join while a championship is running. Limits: if the host disconnects mid-series the new host's UI is not re-synced (use Esc to end); a player who leaves scores nothing afterwards; tested with 2 players only.

**Online bots:** the host's client simulates the bots (real `BotDriver`s, full collisions with the host's car) and sends each bot's state like a player's (`state` with `bot: index`); other clients show them as puppets and collide with them on their own car. Bot count and skill are part of the shared room config and of the applied-settings fingerprint. If the host disconnects the bots stop (retired). Limits: bots react to the host's view of the other players (puppets, slightly delayed), so guests may see bot-vs-bot or bot-vs-other-guest contact that differs a little; max 6 bots online (message rate); only tested with 2 players.

**Limits (not hidden):**
- **Trust-based, client-authoritative:** a modified client can cheat (teleport, ignore damage, fake lap counts). Fine for friends, not for public play.
- Physics is not deterministic across clients; positions of other cars are approximate (dead-reckoning, ~30 Hz, typically within a few metres at speed over a good connection). Contact may feel slightly different on each screen.
- The countdown starts when each client receives `ready`, so start times differ by the network latency between clients and the server.
- Tested here: unit tests, a real-WebSocket integration test, and two Chrome windows on one machine through localhost with a simulated 25 ms delay only in the unit test. **Not tested** over a real network, across different computers, with 3-4 players in a browser, or on a phone.
- No server-side persistence, no spectators, no rejoin after disconnect, no text chat, no public matchmaking. For internet play the host must expose the port (or deploy `scripts/dev.mjs --dist` somewhere with WebSocket support).

## v0.9: strict pit limiter + animation, and Watch mode

**Pit stops.** The pit lane has a hard 80 km/h limit for every car (player and bots): inside the lane the car's throttle is cut, brakes are applied above 97 % of the limit and speed is clamped after each physics step, so it cannot be exceeded even with full throttle (unit-tested). The HUD shows `PIT LIMITER 80 km/h`. During the stop the car is jacked up, the four wheels come off and are carried away/in by crew, and a lollipop man signals stop/go (`src/game/pit.ts` `pitAnimation`, `src/world/pitCrew.ts`). Crew meshes are simple boxes.

**Watch mode** (lobby → *WATCH RACES*). An endless programme of 12-car, all-bot races (3 laps, rotating circuits) with a 25 s grid betting window. Money is saved in `localStorage` (key `f1game.watch.save.v1`).
- *Earning:* race normally (prize money by finishing position, paid on the flag in races with laps), work a 60 s vendor shift at the staff counter in the stands, or win bets.
- *Odds:* computed from running order, gap and remaining distance with a 10 % house margin, updated twice per second; betting closes when the leader starts the last lap; bets are refunded if everyone retires. **All bots have equal pace, so odds reflect position and grid slot only, not driver skill.**
- *Live:* third-person character walks the existing grandstand to a promenade with a burger stall, snack bar (mood), staff counter (vendor job) and betting booth. W/S/A/D, arrows turn, Shift runs, E interact, B bet list.
- *Home:* first-person apartment. Five homes (studio → mansion) and 14 furniture pieces. Tab opens the overhead editor (click to place, click to select/move, R rotate, X store, sell for 60 %, buy homes; furniture is carried over and stashed if it does not fit). A TV must be bought and placed; walk up and press E to cut to the broadcast. TV tiers: Tube (CRT look, low resolution, 2 channels, 1 commentator, basic graphics), HD (4 channels incl. timing wall and pit cam, 2 commentators, timing tower), 4K (6 channels incl. heli cam and telemetry, 3 commentators, full graphics). P opens the phone betting app.
- Commentary is generated from race events by fictional commentators (captions; V toggles browser speech synthesis, **untested by ear**). The phone UI is generic.
- Verified: 161 unit tests (odds, wallet, layout, vendor, commentary, session, walker), `npm run e2e:watch` 36 browser checks (walk, bet + payout flow, food, vendor pay, editor place/move/rotate/store, buy home, TV broadcast and channels, phone bet, persistence).
- **Not verified:** real-GPU frame rate; a human playing it; the bet *win* path in the browser (only unit-tested); commentary voice and audio.
- Limits: no NPC crowd interaction beyond scenery, no multiplayer in Watch mode, prize amounts and prices are untuned guesses.

## Controls

| Key | Action |
|---|---|
| W / Up | Throttle |
| S / Down | Brake (reverse when stopped) |
| A / D, Left / Right | Steer |
| E / Q | Shift up / down (manual gearbox) |
| T | Toggle automatic / manual gearbox |
| C or 1–4 | Camera: chase, cockpit, hood, TV |
| R | Recover car to track; Shift+R back to start |
| P | Pause; M mute; H hide help |

Gamepad and steering-wheel input modules exist but have **not** been tested on hardware.

## Architecture

- `src/core` math, fixed-step loop, seeded random.
- `src/physics` tyre model (combined slip, friction ellipse, load sensitivity), vehicle (per-wheel load, weight transfer,
  aero, differential, gearbox), surfaces, wall collision.
- `src/tracks` spline track with arc-length progress, offset and surface lookup; `circuits/prototype.ts` is the test circuit.
- `src/input` keyboard, gamepad, wheel, manager.
- `src/cameras` chase / cockpit / hood / TV rig.
- `src/engine` mat4, mesh builder, WebGL2 renderer.
- `src/world` circuit, scenery, sky and car meshes.
- `src/game` game loop (fixed 1/120 s step, interpolated rendering). `src/ui` HUD. `src/audio` procedural engine sound.
- `scripts/` build, dev server, browser e2e test. `tests/` unit tests.

Coordinates: x/y ground plane, z up, heading counter-clockwise. Wheel order FL, FR, RL, RR.

## What was verified

- `tsc --noEmit`, `npm run build` succeed.
- 161 unit tests pass (tyres, wear, damage, vehicle, track, circuits, wall and car collisions, bots, whole races on every circuit, pit stops, input, cameras, loop, matrices, mesh winding).
- 65 browser checks pass (lobby, circuit preview, 8-car race start, pit stop, plus all earlier driving checks) in real Chrome (software WebGL) on both `npm start` (port 8083) and the built `dist/` bundle:
  rendering, keyboard driving, steering, braking, gears, wall contact, camera switching, recover, no console errors.
- Measured: 0–100 km/h about 3.1 s, top speed about 320 km/h, scripted lap about 53 s without wall hits.
- Bugs found by testing and fixed: reverse engaging while sliding, reverse stuck on gravel, spins from over-large
  steering lock at speed, auto-shift on wheelspin, terrain normals not normalised.

## Known issues / not verified

- **Steering lock** is limited by available grip at speed. This is an input-range mapping, not a stability assist,
  but it is a judgement call against the "no assists" rule. Review it.
- Frame rate was only measured on software GL (about 10 fps); real GPU performance is untested.
- Engine audio is only tested for construction and no errors, not by ear.
- Gamepad / wheel untested on hardware. No human driving-feel evaluation yet.
- No skid marks or tyre smoke; damage is not shown visually on the cars (only in the HUD and handling).
- Bots are tuned by simulation only; no human has raced against them. Pack racing in tight places (first corners) can still cause crashes.
- Nitro is player-only. Bots do not use nitro.
- Multiplayer limits: see v0.7 above (trust-based, no rejoin, untested over a real network).
- Wall collisions are simplified corner impulses.
- Replays, weather, qualifying, car upgrades/setup: not started.

## Next

1. Milestone 2 per the master prompt.
2. Optional Three.js port isolated to `src/engine`, `src/world`, `src/game/game.ts`; optional Rapier for non-car bodies.
3. Tune handling with real-player feedback.
