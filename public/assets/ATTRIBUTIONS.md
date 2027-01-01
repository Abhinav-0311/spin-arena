# Spin Arena Asset Provenance & Attributions

All assets shipped in **Spin Arena** are original Slop Studios creations, procedurally generated in-engine, or properly licensed real-world Wikimedia Commons recordings.

## Recorded Audio Assets (`public/assets/audio/`)
Mono 32 kHz MP3 stems trimmed, filtered, and loudness-normalized with `ffmpeg` from real-world recordings:

| Game File(s) | Original Work | Author | License | Source URL |
|---|---|---|---|---|
| `clang_1.mp3`, `clang_2.mp3`, `clang_3.mp3` | `Metal_Clanging_Noises.ogg` | Camshaft64 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | https://commons.wikimedia.org/wiki/File:Metal_Clanging_Noises.ogg |
| `clang_heavy.mp3`, `parry_ring.mp3` | `Hitting_a_wire_cage.ogg` | stephan | Public domain | https://commons.wikimedia.org/wiki/File:Hitting_a_wire_cage.ogg |
| `metal_clatter.mp3` | `Dropmetalthing.ogg` | Secretlondon | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | https://commons.wikimedia.org/wiki/File:Dropmetalthing.ogg |
| `ui_tick.mp3` | `Putting_down_thin_metal_object.ogg` | stephan | Public domain | https://commons.wikimedia.org/wiki/File:Putting_down_thin_metal_object.ogg |
| `burst_1.mp3` | `Explosion 10.ogg` | tcpp | Public domain | https://commons.wikimedia.org/wiki/File:Explosion_10.ogg |
| `burst_2.mp3` | `Explosion-LS100155.ogg` | Fg2 | Public domain | https://commons.wikimedia.org/wiki/File:Explosion-LS100155.ogg |
| `dash_whoosh.mp3` | `Howling wind.ogg` | Tvabutzku1234 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | https://commons.wikimedia.org/wiki/File:Howling_wind.ogg |
| `spin_hum.mp3` | `Lextek XP13C Exhaust Sound- Kawasaki ZX-6R 2014.ogg` | Lextek Products | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | https://commons.wikimedia.org/wiki/File:Lextek_XP13C_Exhaust_Sound-_Kawasaki_ZX-6R_2014.ogg |
| `ambience.mp3` | `Rain against the window.ogg` | cori | Public domain | https://commons.wikimedia.org/wiki/File:Rain_against_the_window.ogg |
| `scrape.mp3` | `Small pebbles on concrete.ogg` | earthcalling | Public domain | https://commons.wikimedia.org/wiki/File:Small_pebbles_on_concrete.ogg |

## 3D Models, VFX, & Artwork
- **3D Tops (`public/assets/models/blades/*.glb`)** — Reference-modeled spinning tops with built-in face caps & raised emblems generated via `scripts/build_reference_tops.py` in Blender.
- **Stadium, Props & Audience (`public/assets/models/*.glb`)** — Original sculpted arena bowl, sanctuary props, and spectator meshes created in Blender 5.3.0.
- **Pilot Portraits (`public/assets/bladers/*.jpg`)** — Original stylized character portraits created for this project.
- **Sparkle VFX Assets (`public/assets/vfx/sparkle_star.png`, `spark_streak.png`)** — High-resolution crisp incandescent diffraction star & tapered spark textures generated cleanly for Spin Arena.
- **Slop Studios Mascot (`public/assets/slop-logo.webp`)** — Official Slop Studios brand mascot.
- **Cover, Banner, Hero & Social Art** — Original Slop Studios artwork for Spin Arena.
- **3D Engine** — [Three.js](https://threejs.org/) (`MIT` License).
