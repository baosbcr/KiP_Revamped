# Status (2026-12-05)

Pilot skeleton works: TV lobby (QR code, coloured 3D characters), phone join, colour pick, and rejoin after a reload or
dropout. Tested with simulated phones in a browser. Design: [DESIGN.md](DESIGN.md).

**Real phones (fixed 2026-10-29):** the phone hung because **Tailscale** was capturing the home LAN. AvoCantigas
advertises `192.168.1.0/24` as a subnet route, and LASUS-Windows accepted it (Tailscale metric 5 beat Wi-Fi 35). So
every reply to the phone went into the tunnel. The fix while physically in Portugal: `tailscale set --accept-routes=false`.
Set it back to `true` in the dorm. The router and NOS settings were never the problem.

**Selfie masks (2026-10-29):** phone takes or picks a photo, crops it to a circle (drag, pinch, zoom), sends a ~10–40 kB
JPEG. The TV shows it on a curved paper mask on the head bone. The photo stays in server memory only, goes only to the TV
and its owner, and comes back after TV or phone reloads. Works on João's Pixel.

**Lock-in (2026-10-29):** players lock in once they have a face (name, colour and face then can't change until
they unlock). The TV shows ✓ and "waiting for …". Start needs every *connected* player locked in (min 2). Offline players
don't block the start. The server enforces all of it.

**Question loop (2026-12-05):** 9 questions per game from Open Trivia DB (one session token per server, so no
repeats over an evening), falling back to `packs/starter.json` when offline. Each question: 20 s answer window (ends
early once every connected player has answered), then everyone walks into their answer arena and the right one lights up,
then one combined tally (bounce-back scoring since 2026-12-16, below). Then final standings, and "Play again" back to the lobby with
the same players. The host reads the question aloud with the browser's voice (mute button on the TV). Played through in
the browser with two simulated phones, including TV reloads mid-question. **Not yet tried on real phones or a real TV.**
Timings are placeholders in `shared/protocol.ts`.

**Character effects, first pass (2026-12-07):** `client/tv/effects.ts`, used by every `Avatar` (`setBoxes`,
`setCondition`, `popBoxes`). Boxes drop onto the head and stack (crouch deeper per box, fists braced at the head's sides: the chibi
arms can't reach over the head). Conditions combine on one character: Freeze (ice block that moves with them, pose
stops, frost tint), Gloop (green ink pouring down from the head, deeper per stack), Dizzy Wizzy (float, spin, wobble, an
extra axis per stack, stars), Big Shak (vibration, harder per stack), Sike! (cyan hologram that crashes and blinks out),
Bomble (a dog plane per stack circling overhead with our stubby cartoon nuke strapped under it, each its own colour,
propellers on the TV; it drops its nuke at the move to the question, `dropBombs`, already called from the question
step). The phone's Bomble sounds (barks, hum, drop whistle) are ready in `client/bomble-sounds.ts` (`phoneBomble`,
`phoneBombsDrop`) and drive the phone's Bomble screen (`client/phone/bomble.ts`: the bombs flying over the answers, touch one and it
blows up), tried at **`/phone-lab.html`** (dev only, landscape; open it on a phone on the same Wi-Fi). The phone page and the lab ask to go full
screen (and lock sideways) when they open. HTTPS runs alongside on port 3443 (self-signed), for the sensor debuffs later.
The lab's answers are now the TV-tray cards (direction C), and it
has **Gloop** too (`client/phone/gloop.ts`: flat goo over every card, one coat per stack, rub to read, tap to answer
once 90% of a card is clean, silent) **Freeze** (`client/phone/freeze.ts`: an ice block per card, tap to
break) and **Nibblers** (`client/phone/nibblers.ts`: letters already eaten, a rat per card), so the debuffs can be tried together. The lab's only button is **New question**: the debuffs are set from
the PC (`/lab/debuffs?bomble=&gloop=&freeze=&nibblers=`, dev only), and `scripts/phone-reload.mjs` reloads it on an Android
phone over adb + Chrome remote debugging. On a PC the lab shows in a
915 × 412 phone frame. **In the real game too** (2026-12-13): the phone's answer screen now uses the same tray
cards, landscape. A debuff given to a player lands on their **next question and lasts that question only**; until Power
Plays exist they're given from the PC: **`/dev/debuff?player=Name&bomble=1&gloop=1&freeze=2&nibblers=1`** (dev only;
adds stacks, negative takes them off, `room=CODE` if more than one game runs; plain `/dev/debuff` shows what's on and
waiting). The TV shows Freeze and Gloop on the character for that question, and Bomble's plane from the moment it's
given (it drops its nuke as the question comes up). Nibblers has no TV look yet. Bomble loads (with three.js) only
once a player gets it. A bomb's timeout is 2 s, my stand-in until the game sets one. The FX lab can also play one player's phone sounds. Boxes and conditions never overlap: `popBoxes` covers the stack and then the
whole player in white smoke, swaps the boxes for their conditions inside it, and fades to reveal them (about 2 s). Try them at **`/fx.html`** (dev only). Not wired into the game yet, since
boxes don't exist in the game yet. Open: nameplates sit over the boxes; Nibblers (Quaternius rat, to wire in) and Trade Offer have no look yet.

**Question flow and box toss (2026-12-16):** each question is now boxes → read → answer → reveal → tally (DESIGN.md,
Question stage). The TV tosses the boxes in a close-up, pops them, shows the players and the question while they read
and answer (no trays), and pans out to the 2×2 trays at time-up, where frozen players' ice shatters. The phone shows
"Look at the TV" during the toss, reveal and tally (no right/wrong), only the question while it's read, then the answers
with their debuffs already on. Until the pick screen exists, every player throws one random Power Play each question
(all nine now, 2026-12-16: debuffs and Double Trouble at an opponent, Doubler / 50/50 / Bet on themselves, Points Party
for the table); **`/dev/powers?random=0`** turns that off for games started after (on by default in dev), and
**`?only=bet,party`** draws just those (`?only=` for all again). Buff boxes land at their owner's feet and pop with the
rest; a Points Party box opens into a disco ball hovering beside its thrower, winched up out of the picture once the
toss is over, and lowered back over the trays for the tally with sweeping, strobing coloured spots (Bomble's dog planes
swerve round a ball in their way); Double
Trouble is one box that pops into two debuffs. The phone greys out 50/50's two answers and shows the player's buffs
next to the question number. The tally adds a clock per buff, and a negative total's clock turns red. The trays are
about 2.2× bigger (7.6 × 6), the answer printed in the middle with its shape under it in a rounded box, and players
stand at seeded semi-random spots round it (never on it, in front of it, or right behind someone). The trays are there
from the read on but out of the picture: the answering shot looks down on the players with their feet just above the
score strip, the landing strip a bit further back. The box toss has no trays (a separate place). Answering is framed like the toss, with plenty of floor in front: the landing
strip is 12 m behind the trays, so at time-up the players run there, and the trays shot frames just the grid.
Tally turns (shared `turnPlan`): place and speed merge into one clock (red when negative); then every buff clock pops
in one at a time (doubler gold, one lilac per Points Party, bet green) and they merge into a buff total; that merges
into place + speed. The doubler and each Points Party add place + speed again (0 and -60 with a party: another -60).
Buff boxes at the feet burst in their own cloud at the pop. **TV lab** (dev only): **`/tv.html?lab`** runs a whole game in the page with the server's own game logic and made-up
players who answer by themselves, no room and no bots. Its panel sets the number of players and the Power Plays drawn,
skips to the next step or holds the current one; `window.__lab` drives it from the console. Gloop now clears a
coat per pass without lifting the finger. Bomble's dogs bark on the phone from the pop to the drop only. Played through
with a bot and a real phone over USB tethering. Open: name tags sit over held boxes; with
USB tethering on, the TV's join address switches to the USB one, which Wi-Fi guests can't reach.

### Nibblers on the TV (2026-12-16)

Rats at the player's feet for Nibblers (`client/tv/rats.ts`): low-poly and built in code, rigid, 1 + stacks of them.
João picked "Derpy conga" from five behaviours tried side by side at **`/rats.html`** (dev only; stacks, walk and
camera buttons): mostly each rat for itself with its own interest in the player, now and then a herd that trains round
the feet and turns in to nibble. They show from the read step and scatter at time-up. The read shot now keeps the
floor round the feet in view. Checked in a game with two bots at 16:9. Open: rats of two players standing close can
overlap (no-stacking only works within one player's rats).

### Toss tour, spacing, round ice (2026-12-16)

Players stand 3 m apart on the landing strip; with more players the row moves back (and the fog with the camera). The
toss is slower (throws 1.2 s apart, 1 s flights), and after the last box lands the camera visits each player for about a
second, then pans out for the pop (`TOUR_EACH_MS`, `popStartMs`; the view's new `tour` lists who, so the server, TV and
phone agree on when the pop is). Walk steps now match each player's speed and start out of step. Freeze's ice is a
snug round column from the top down (1 stack the head, 4 the full body), only the bones inside it lock (the ice follows the chest, nearly
upright; dead straight at 4), hands stop against it, the frost tint stops at its edge, ×1's hands feel the ice's underside, ×3 (ice below the knees) topples forward or back (sideways where there's room)
with the feet failing to catch it and stays down, the ice is frosted instead of glassy,
and past 4 stacks it wears a snow cap with a snowman or ice-crystal prop (code placeholders). Nibblers' rats keep outside the ice once it reaches
them. The Nibblers lab has a **Freeze ×1–4 lineup** button and a picker for any animation (default: idle with the lock-in
fiddle, as in a question). Open: name tags sit over the props, as over boxes. Checked on the TV with 4 and 8 bots at 16:9; the dev TV exposes
`window.__tv` (camera, avatars, shot) on localhost for checks. The box step gets long with 8 players (about 24 s).

## Next
1. Playtest the loop on real phones, then tune timings and the camera.
2. Next milestone: the topic wheel (votes + wheel powers), so players pick categories.
3. Then the Power Plays and box delivery.

### Bounce-back scoring and the alarm-clock tally (2026-12-16)

Scoring follows DESIGN.md's bounce-back formula (`scoreQuestion` in `server/game.ts`, numbers in `shared/protocol.ts`,
tested): rank points by place among the right answers plus speed points in each player's own range, which narrows on
top and widens below the further they lead the lowest connected player. Wrong answers cost points, no answer costs
nothing, totals can go negative, equal times share the better place. The TV's side panel is gone in a game: totals sit
in a strip of halogen seven-segment readouts along the bottom, one case per player with the name inside, in join
order. The tally goes one player at a time (DESIGN.md, Open questions: score readouts): the camera moves in, a white
"place" and a black "speed" alarm clock pop in over the head one after the other and count up from zero with a flip
click each, merge into one "points" clock that stays, and once everyone's done all the clocks drop into the strip at
once. Answers are printed on the tray floors (no floating labels); the trays shot is lower than before. The mute
button floats top right. TV sounds (`client/tv/sfx.ts`) are placeholders made in code, and need a click on the TV
page first (browser rule); in the app's Browser pane João heard none, so check them in a normal browser. Checked with four bots, and frame by
frame with `window.__tv.tallyAt(t)` (dev only: replays a tally with made-up points frozen at t s). Not yet: Points
Party, Bet, Doubler and Trade Offer in the tally (each would be one more clock); the real flip sound.
