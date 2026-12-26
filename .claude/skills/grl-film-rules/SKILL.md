---
name: grl-film-rules
description: Type, motion, end card, export and naming rules for every GRLHOOD film, reel or ad video. Use before making or changing any GRLHOOD video, title card or end card.
---

# GRLHOOD film rules (approved by the owner, Dec 26, 2026)

Rethink the whole frame, never nudge one number. Before showing anything, look at it as a designer who did not make it. A correction on one film counts for all films.

## Type
- One font for every word: SF Pro Display Medium. No bold, no italics, no gradient colours, no em dashes, no full stop on short labels.
- One size for every line of a title. Capitals 90 px on a 1080x1920 frame, white between two lines 42 px, never more than about half a capital.
- Ink `#141416` on white, white over photos or black. Only the key word is pink `#F8C8D7`, inside its line; never a whole pink card.
- A true side note is small and grey (capitals 39 px), 60 px away from the title.
- Everything is left aligned on x = 132, with 132 px free on both sides. The block's centre sits at y 944, a little above the middle.
- Over a case: capitals 57 px, 27 px between lines, and clear air down to the case.
- Two or three short lines. Break a line where a person would breathe.

## End card, the same on every video
Small black GRLHOOD logo (288 px wide), then "Design yours / now on" big (capitals 102 px), then "www.grlhood.in" small and grey. Left aligned on 132, 66 px of white above and below the title. No pill, no pictures, no pink.

## Motion
- Measure it, don't guess: chart the speed of tracked points frame by frame. Good: starts from rest, one clear peak at 25 to 40 % of the move, long soft landing. Bad: plateau (linear), cusp, dead stop, spike.
- On the drop something arrives with momentum: full speed at the cut, then about 0.9 s of landing, with real motion blur while it is fast.
- One direction of travel per film. One thing leaves, then the next arrives; they overlap 6 frames at most.
- Backgrounds are the slowest thing on screen and are already moving when they appear.
- Nothing is ever parked: a 3 % push, a turn under half a degree and a few px of float on slow sines, under .35 px a frame.
- Match cuts share one push from rest that builds into the next beat; the case stays locked in place on every cut.
- Hard cuts are only for full pictures (match cuts, short photo flickers). When the design changes on a case that stays on screen, the new one washes over the old one in about 0.28 s, fastest on the beat.
- An old title is gone before the next one shows: its exit starts at least 0.2 s before the next title's first word. Look at the frames of every title change.
- Each move peaks on a real accent of the song. Quiet music means slow glides.
- Cut on the music, not on a counted beat: listen for every laugh, word, clap and kick (measure voice, bass and high sounds separately) and give each strong one its own new picture. The first cut lands on the first of them; none is skipped. Then hold the last picture until the drop.
- The film starts on the voice or the hook, not before it. The first match cuts come within 2 to 4 seconds.
- Never: bounce, zoom dives, zooming stickers, sticker bursts, pops, jitter, more than 2 or 3 short flickers.

## Picture and sound
White backgrounds, a soft light bloom (never on text), fine film grain. One unbroken stretch of the original song with a soft fade or quiet reverb at the end, about -14 LUFS. A voice sits on top with the music about a third lower, and every line starts with its slide.

## Words
"GRL® Case Studio", "1000+ stickers". Keep the owner's own words. Say GRL as "girl" in a voice-over.

## Export and folders
- Master: 1080x1920, true 60 frames a second (check that no frame is doubled).
- Instagram copy: 1080x1920, H.264 High, 30 fps made by averaging pairs of frames but never across a cut, about 4 to 7 Mbps, AAC 48 kHz, index at the front, no B-frames (they made the picture start up to two frames after the sound, so every cut felt late). Check the cuts against the sound in this copy, not only in the master.
- Dropbox: `/1 MARKETING/2026/2026-12 GRL Case Studio Films/FINAL` holds only finished, ready-to-post files in three ad set folders: `1 Make Your Own Case`, `2 Photos, Memories and Gifting`, `3 Meet the Case Studio`, each with `Without Voiceover` and `With Voiceover`. Names: `<Film> - <Opening>.mp4`, voice versions `<Film> - <Opening> - <Slides or Casual> - <Voice>.mp4`. The 60 fps masters sit in `ASSETS/60 fps Masters`. Old versions move to `/9 ARCHIVE`, nothing is deleted.
