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
then one combined tally (500 base + up to 500 for speed). Then final standings, and "Play again" back to the lobby with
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

## Next
1. Playtest the loop on real phones, then tune timings and the camera.
2. Next milestone: the topic wheel (votes + wheel powers), so players pick categories.
3. Then the Power Plays and box delivery.
