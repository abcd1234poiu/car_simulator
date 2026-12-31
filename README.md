# Metro Cab

A browser driving and taxi simulator built with React, Three.js and Web Audio.
The default drive is a locally bundled, simplified northbound or southbound
Malaysia PLUS North–South Expressway journey. The original Southern
California-inspired taxi world remains selectable as **Original City Shift**.
The city map is not a one-to-one copy or data extracted from GTA V.

## Run

```sh
npm install
npm run dev
```

Use `npm run lint`, `npm test` and `npm run build` to validate changes.

## Volt R and traffic

Choose **Volt R** in the fleet and press **I** once to power up. This fictional
2 MW electric hypercar uses one fixed reduction gear, regenerative braking and
an oversized 2,200 kWh arcade battery for long drives. **U** recharges it.

In highway **Drive assist**, move **Traffic** between Empty, Light, Normal,
Busy and Heavy. Changing density repopulates both carriageways. The setting
survives repairs, teleports and restarts within the drive. For a speed run,
select **Empty**, then **Extreme**. The Volt R raises the default cruise target
to 600 km/h; adjust the slider to set a lower target. Bends and traffic reduce
the actual speed. Run `node scripts/volt-endurance.mjs 0` to simulate both
PLUS routes at 120 Hz without rendering. Use 1–4 for increasing traffic.

## Malaysia PLUS highway routes

- Choose **PLUS Northbound** (Johor Bahru → Bukit Kayu Hitam) or **PLUS
  Southbound** (reverse direction) on the fleet screen. Each route is about
  805 km, with real route geometry, elevation samples and named exits.
- The route data is bundled in `src/maps/data/{north,south}.json`, so the drive
  does not fetch the route at runtime. These files are 80 m samples of the
  publicly served [Berkelana](https://kelana.ridhuandaud.my/) OSM/SRTM-derived
  route packs; the original scenery assets are **not** copied.
  See [data attribution and licence](DATA_LICENSE.md).
- The 3D scene builds only a roughly 3.6 km road/terrain window around the car,
  with instanced palms, shared road meshes and a floating local origin. It does
  not render the full country at once. A full-route map and named teleport
  points are available from the map button.
- Vehicle physics uses fixed 120 Hz steps and rendering follows the display
  refresh rate, with render interpolation between steps. The highway HUD displays
  measured FPS. Rendering uses detailed car models when available and adapts
  resolution to frame time.
- Existing car models, engine sound, gearbox, tyres, suspension and controls
  are preserved. Highway driving is free roam; taxi dispatch is still in the
  original city mode.

## Replacement road world

- One continuous, larger drivable map: Los Santos street districts, Vespucci
  and Del Perro coast, Vinewood Hills, Sandy Shores, Paleto Bay, and the new
  Bayview City across the river.
- Named through roads include the Great Ocean Highway, Route 68, the Senora
  Freeway, the Olympic Freeway, Highland Parkway and the A7 Autobahn. The A7
  crosses an elevated river bridge and continues around Bayview's freeway ring.
- Hills and valleys use a shared height function for the terrain mesh, road
  grades, vehicle physics, camera and taxi markers. The City Crest and Bayview
  Rise climbs bring noticeable grades close to the cities and autobahn; use
  their teleport points to try uphill and downhill driving immediately.
- The 3D road ribbons, collision/off-road detection, steering assist, route
  graph, taxi stops, dispatch phone, HUD minimap and full map all share the
  same `ROAD_SEGMENTS` data. There is no hidden legacy city map in gameplay.
- Road widths are scaled to the car, and the road deck clears the rendered
  terrain across its full width. The car follows that same deck at junctions,
  preventing grass-covered lanes and sinking on Chumash hills or city streets.
- Freeway shoulders and outer lanes count as paved road even where a narrower
  city street overlaps the freeway. Off-road penalties begin on the grass.
- Both cities have deterministic buildings with window facades, varied heights
  and solid collision. Terrain and water help orient the player.
- Taxi fares, custom destinations, map-click road snapping and teleport points
  work throughout the replacement map.
- The vehicle model, engine audio, gearboxes, aspiration tuning, steering,
  braking and driving controls are preserved. Steering is filtered, drifting
  produces tyre smoke and skid marks, and rear-drive cars can power-oversteer
  with traction control off.
- Eco retains gentler part-pedal response, but a fully pressed accelerator now
  requests full engine output and the same high-RPM shift schedule as Sport
  instead of forcing an immediate RPM drop. Steering has a
  progressive speed-sensitive ratio and
  quicker return-to-center.
- Spring stiffness and absorber damping can be tuned before or during a drive,
  with Comfort, Balanced, Sport and Drift presets. Suspension settings affect
  steering response, body pitch/roll and vertical travel.
- Eight cars are available. The fleet cards show rendered thumbnails of each
  car's actual model rather than generic silhouettes. The **BMW M4 CSL** uses a detailed GLB body and a
  550 hp twin-turbo inline-six. The **Honda Civic Type R** uses a GLB body with
  a 320 hp K20C1 turbo-VTEC four and a six-speed manual. The **Perodua Myvi**
  is a lightweight 1.3L city hatch. GLB bodies load lazily; the parametric model
  is used while they download or if they cannot be loaded.
- Aspiration includes **Turbo VTEC**, combining turbo boost with a high-cam
  VTEC change. It is the factory tune for the Civic Type R's K20C1 engine.
- Returning from a drive keeps the last used car, engine, aspiration, gearbox,
  tyre and suspension selected. The fleet preview scrolls back to that car, so
  the 3D model and the configuration summary stay in sync.
- Each car has a fuel tank shown on its card and a live fuel meter in the
  dashboard. Consumption is calculated from engine displacement, RPM, throttle,
  boost and engine-specific efficiency; the engine list shows an estimated
  L/100 km, and the HUD shows the remaining litres, percentage, average L/100 km
  and estimated range. An empty tank cuts engine drive. Press **U** or use the
  **REFUEL** button to refill; resetting the run also refills the tank.
- Car models include sloped glazing, window seals, windshield wipers, projector
  lamps, door seams, detailed wheels and body motion over changing road grades.
  The selection-screen 3D preview uses the same model as the driving scene.
- The fleet includes the Perodua Myvi, Honda Civic Type R and BMW M4 CSL
  as GLBs, plus original procedural approximations of the Ford Mustang GT
  and Nissan GT-R (R35). Engine curves and gearbox options are simulator
  tunes, not exact factory specifications. References:
  [Ford](https://media.ford.com/content/dam/fordmedia/North%20America/US/product/2018/mustang/18-mustang.pdf),
  [Nissan](https://usa.nissannews.com/en-US/releases/us-2017-nissan-gt-r-press-kit).
- Exhaust pops and bangs now produce a brief, subtle tailpipe flash and a short
  orange light pulse instead of a large fireball. They are tied to real driving
  conditions: hard high-RPM upshifts, performance downshifts and sustained
  overrun above roughly 25 km/h. Stationary gear changes, idling and low-speed
  driving stay quiet.
- Engine audio blends combustion synthesis with bundled loops, and responds to
  RPM, throttle and gear changes. Intake, tyre and wind noise vary with load,
  speed and off-road driving.
- Braking pitches the car forward in its local frame without sideways roll.
  Switching tabs releases controls without opening the pause menu; the pause
  menu opens only from Pause / `P` / `Esc`. Map routes are cached and the HUD
  refresh and render resolution are capped to reduce stalls on slower devices.

## Main files

- `src/maps/roadWorld.js` — road geometry, terrain, districts, buildings,
  stops, spatial queries, collisions and A* routing
- `src/engine/glbCar.js` — optional GLB car loader, material tinting, wheel
  rigging and safe disposal of cached geometry
- `src/engine/roadScene.js` — Three.js terrain, cities, bridges, roads and
  chase camera
- `src/maps/RoadMap.jsx` — HUD, phone and full-world maps
- `src/engine/freeRoamPhysics.js` — world-space vehicle movement
- `src/taxi/dispatch.js` — taxi fares and stop progression

## Controls

| Key | Action |
| --- | --- |
| W / ↑ | Throttle |
| S / ↓ | Brake / reverse |
| A / D / ← / → | Steer |
| Space | Handbrake |
| Drag the 3D view | Orbit/look around the car; the chase camera recentres automatically once you drive |
| I | Hold for about 1 s to start directly, or tap for dash power and then hold for 0.7 s to start. Release early to cancel. Tap again to stop. |
| U | Refuel the car |
| G | Automatic/manual gearbox mode |
| V / N / F | Reverse/neutral/drive range |
| C + E / Q | Clutch and shift in manual mode |
| 1 / 2 / 3 | Eco/normal/sport |
| T | Traction control |
| R | Reset to spawn |
| P / Esc | Pause |
| M | Mute |

The full map lets you click a road to set a destination and teleport there.

## Audio attribution

Engine sample loops are from [“racing car engine sound loops” by domasx2](https://opengameart.org/content/racing-car-engine-sound-loops), released under CC0 / public domain. The game pitch-shifts them to follow RPM; other transients are synthesized at runtime.

The default **Recorded CC0** sound bank adds loop-optimized car recordings by
FreeCarSoundsGaming: [Muscle Idle](https://freesound.org/people/FreeCarSoundsGaming/sounds/535038/),
[Revving](https://freesound.org/people/FreeCarSoundsGaming/sounds/535041/) and
[Revving 2](https://freesound.org/people/FreeCarSoundsGaming/sounds/535040/).
Four-cylinder cars use ["car idle" by seth-m](https://freesound.org/people/seth-m/sounds/269771/)
for their idle layer. All four source pages mark these sounds CC0. The bundled MP3s are Freesound's public
high-quality previews. The older sound bank remains selectable as **Classic**
on the fleet screen.

## 3D model attribution

- BMW M4 CSL body: [“BMW M4csl” by Mpgs Studios](https://sketchfab.com/3d-models/bmw-m4csl-b53782a00cc240a191d5d7d005af1423), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Stored at `public/models/bmw_m4csl.glb`.
- Honda Civic Type R body: [“2023 Honda Civic Type R” by Ddiaz Design](https://sketchfab.com/3d-models/2023-honda-civic-type-r-8c9484184a2b4254aafd67418b8c18db), licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). Stored at `public/models/2023_honda_civic_type_r.glb`. **This licence is non-commercial and share-alike; replace or relicense this model before any commercial distribution.**
- Perodua Myvi body: [“2005 Perodua Myvi” by zairiq-zairiq-123-pixar-cars-bfdi](https://sketchfab.com/3d-models/2005-perodua-myvi-d43201cddbfb4ea79cfb8f6945d726be), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Stored at `public/models/2005_perodua_myvi.glb`.

The GLB bodies are loaded asynchronously at runtime. High-detail bodies are
merged by material after loading, which reduces draw calls (the Civic Type R
drops from 941 separate meshes to a few dozen merged meshes) while keeping its
wheels independently animated.
