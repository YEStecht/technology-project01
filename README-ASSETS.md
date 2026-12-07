# Bridge Challenge assets
Extract at repository root; merge with existing directories, do not delete existing assets.
All source images preserved byte-for-byte.
- backgrounds/office.webp: shared title and office background
- backgrounds/mission-01.webp through mission-08.webp
- npc/mission-01 through mission-08: idle, blink, talk, worried, happy, special PNGs
- letters/: closed, open, paper
- rewards/: rosette-01 through 03
Paths above are relative to bridge-challenge/public/assets/. NPC manifest and original README retained in npc/.
Use Vite base-aware asset URLs. Load assets on demand; avoid preloading all missions. Existing vehicle/tool assets are not included. No further optimization or visual changes performed. NPC animation alignment, transparency edges, rosette edges and in-game layout still require visual QA. No Git operations performed.
