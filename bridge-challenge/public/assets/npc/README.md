# Bridge Challenge NPC assets
48 PNG frames, 480×640 RGBA. Approved source sheets, no regeneration.
Use idle as default, blink briefly (~100 ms), alternate idle/talk during dialogue, worried on failure, happy/special on success. Preload frames; keep a fixed display box and bottom-center anchor. Respect reduced motion.
QA pending: grid crops may clip or include adjacent pixels; inspect all edges, especially wide gestures. RGB backgrounds were removed using edge-connected dark pixels. Exact eye/mouth-only alignment has not been achieved; do not claim animation is verified. No git commit or push.
