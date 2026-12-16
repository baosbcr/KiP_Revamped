# KiP Revamped — game design (living draft)

Timings are placeholders. They get tuned once the game runs.

## Pilot goals (agreed 2026-10-28)
- **Audience:** a private pilot with friends, then an open-source release. Memes and assets get cleaned up before release.
- **Roles:** João designs and playtests, Claude builds. There is no deadline, so quality comes before speed.
- **Setup:** a laptop on HDMI runs the server and the TV page. Phones join over the home Wi-Fi.
- **Phone controller: always landscape** (2026-12-06), in every stage, not only the special rounds. The four
  answers sit **2 × 2** (top left, top right, bottom left, bottom right; 2026-12-07), not in a row.
  **The contrast is the answer, not the colour** (João, 2026-12-07): the words are the darkest, biggest thing on a
  card; arena colour and shape stay soft. The cards need more life than flat blocks. Storyboard:
  https://claude.ai/artifact/G3Wuqbg3QphuQzwgXjxmGi
  - **Look: the TV trays** (direction C, João's favourite, 2026-12-07): white glowing panels in gold frames, the arena
    shape as a small coin, the words in the room's dark colour.
  - The phone cards **don't have to match the TV** (2026-12-07).
  - **The phone shows no result** (2026-12-07): nothing about right or wrong is known on the phone. The reveal is
    the TV's alone. The current
  phone page doesn't handle orientation yet. It **asks to go full screen** when it opens (2026-12-07,
  `client/phone/fullscreen.ts`), which also locks it sideways where the browser allows (Android); "Not now" leaves a
  full-screen button in the **top-right** corner, which also **leaves** full screen once in it. iPhones only allow full
  screen for videos, so they get no prompt. The **top-left** corner has a **settings** gear (2026-12-07,
  `client/phone/settings.ts`): for now a **volume slider** for the game's sounds on that phone, remembered there.
- **Players:** usually 6–8, so timings and the arena layout are tuned for a full house. A game lasts about 30 min.
- **Content:** English only. Questions come from Open Trivia DB.
- **Look:** the KayKit chunky toy style.
  - **The characters are the stars of the show** and the main visual draw (2026-12-05). Art effort goes into each
    player's costume gimmick around their selfie mask, their acting, and lighting them; the camera keeps them big.
  - **Backgrounds are interesting but tone-defined** (2026-12-05): lots of shape, all in one hue per room, low
    contrast, so they never compete with the characters. Saturated colour is kept for players, answers and gold.
    Exception: the finale may be loud. Reference board: https://claude.ai/artifact/DLJmg81d5SwaoFN3u22i4a
- **Host:** a KayKit character with a TTS voice, read through a swappable voice adapter. The pilot starts with
  the browser's built-in voices (Edge's "Natural" voices are good), and Kokoro/Piper can run locally later for
  better offline voices. Reading never blocks: the answer timer runs while the host speaks.
- **Success means:** friends ask to replay, it runs all evening without crashing, and the gags get laughs.

## Pilot scope (proposed): one full evening with friends
**In**
- Lobby: the TV shows a room code + QR code. Phones join over the LAN with a name, selfie mask, colours and a body preset. 2–8 players, tuned for 6–8.
- Loop: topic wheel (votes + the 5 wheel powers) → 4 answer arenas → combined tally, about 9 questions.
- Sorting + Linking (the KiP originals). Both are mostly phone UI, so they're cheap.
- Pyramid finale (simple version).
- Power Plays: Freeze, Gloop, Bomble, Nibblers, Double Trouble, 50/50, Points Doubler, Bet, Points Party, with box
  delivery (stacking, crouch, explosion). Bet uses only the default sign reaction.
- Questions: Open Trivia DB + one custom pack.

**After the pilot**: extra special rounds, rare gags (cough-and-shoot, Bet variants, float-up portal),
custom clips (kiss, body pillow), teams/audience, remote play, host as player, more than 8 players.

## Pillars
1. **No waiting.** Gameplay effects apply instantly on phones. Shows play in *dead time* or in parallel,
   and nothing plays one player after another, so the game doesn't get slower with more players.
2. **One body, many faces.** One shared rig and animation set. Players differ by mask (selfie), colours and
   body sliders. See `prototypes/avatar-viewer`.
3. **Server is the referee.** Phones send *intents*, the server decides, and the TV only renders.

**Dead time** = after a player has locked in an answer, and the whole topic-wheel phase.

## Loop (draft)
Lobby → [topic wheel → portal jump → pick your Power Plays → land on the question stage → boxes drop from the portal,
thrown and exploded → question → reveal] × N
→ special rounds → finale. The move into the question stage has no animation for now.
**Ground portals are the transition between rounds.**

## Topic wheel (replaces KiP's doors + Power Play menu)
- The categories on offer (the KiP "doors") become chunks of a wheel of fortune. Each has a base size,
  and **each vote enlarges that chunk**. Chance always decides; votes only tilt the odds.
- The wheel spins for a fixed time, then **stops abruptly** at timeout. The chunk under the pointer is the next topic.
- **The wheel becomes the portal** (2026-12-05). The stage, side on, seen from an angle so the players and the wheel
  are both readable:

  ```
   players          gap        [wheel]  ->  (( portal ))
  ---------  jump  -----   ----------------------------
  ```
  1. The wheel stands **upright** at the far end, facing the camera, while players stand on their platform voting and
     firing powers.
  2. When it stops, the winning slice **conquers the wheel**: it grows until it fills the whole pie.
  3. The wheel **falls flat** onto the floor and **grows into the ground portal**.
  4. Everyone walks from the platform towards it and jumps down into the portal, which leads to the question stage.
  - **The gap exists only for the cliff-push gag.** Normally the path is flat. When someone holds that gag, the floor
    splits open into a gap (`Jump_Full_Long` to cross it), so its appearance is itself a tease: someone's about to go over. Like KiP's doors, this is the "where are we going next" stage.
- **Wheel powers**: handed out at random at game start, one use each, playable while the wheel spins.

| Power | Effect |
|---|---|
| **Inverse** | Swaps the size of the player's picked chunk with the chunk that is largest *right now*, so inverses ping-pong. Several players can fire it until the wheel stops. If theirs is already the largest, the token isn't spent |
| **Overwrite x** | Paints a slice of x% of the whole wheel, at a random spot, with the player's category. It can cover parts of any chunks, including their own. x is rolled when the power is received. The new chunk can be targeted by Inverse. With two chunks of one category, Inverse uses the largest |
| **Bump** | Adds a last burst of spin speed (still stops at timeout) and **knocks a Wedge out** |
| **Reverse** | Reverses the spin direction. No effect on a wedged wheel |
| **Wedge** (bow / spear / knife toss) | Pins the wheel in place. Other powers still apply until timeout |

## Question stage
- As in KiP: the 4 answers are 4 boxed arenas (framed panels on the floor), with the question above them.
- When time is up, everyone walks to their chosen arena at the same time. Nobody moves before then,
  so nobody can copy. Then the host reveals, the right arena lights up, and the characters on it celebrate
  while the others react.
- **One combined tally.** At the reveal the server already knows every answer, so it calculates final points,
  including Points Party bonuses and Bet payouts, all at once. The TV then counts everyone up in a single
  pass. Each counter shows colour-coded segments: base points, then party bonus, then bet points, and the Bet
  mask goes up when the bet segment starts. Bets and parties make that player's count a bit longer, but they
  never add a second round of tallying. A question with no Bet or Party has no extra time at all.

- **Layout and flow, approved 2026-12-05** (from the stage-3 storyboard):
  - Players land on a **landing strip at the back** and walk onto their tray at time-up, towards the camera, so faces
    stay visible and nobody can copy.
  - Boxes happen on the landing strip, in close-up, before the question. The debuffs' visible outcomes on the
    characters stay visible all through the question.
  - **Players stand 3 m apart on the strip** (João, 2026-12-16), so the toss and the close-ups don't crowd. A longer
    row (more players) moves back from the stage so the shot still fits it; the fog moves back with the camera.
  - **Walking**: the steps match each player's speed (whoever walks further takes quicker steps), and everyone starts
    on a different foot, so a crowd doesn't march in step.
  - **Each question runs: boxes → read → answer → reveal → tally** (João, 2026-12-16, replacing "answers appear with
    the question"). **Boxes**: the close-up toss, only when someone has Power Plays coming. **Read**: the camera
    pulls back to the players and the question; no answers anywhere (no trays on the TV, only the question on the
    phone), 3 s plus 0.2 s a word, at most 7 s. **Answer**: the answers show **on the phones only**, with that
    player's debuffs already on them in the same frame, and the timer starts. **The TV keeps to the players and the
    question while people answer**: showing the trays would give the tiles away. **At time-up** the camera pans out
    to the trays and everyone walks onto theirs.
  - **The trays are a 2×2 grid like KiP's**, in the phone's order (▲ ◆ at the back, ● ■ in front), with the landing
    strip behind them.
  - **The phone says "Look at the TV"** whenever nothing happens on it: the box toss, the reveal and the tally
    (2026-12-16). It shows no result (above).
  - **Scores live in a bottom strip**, so the whole screen is the stage (built 2026-12-16: name with a player-colour
    bar and a halogen readout each, in join order, wrapping to two rows if needed).
  - **The timer is an object** on the back wall (e.g. an hourglass), not a UI bar.
  - Front-row heads must not cover back-row answers: the camera sits high enough to see over them, and each answer is
    printed towards the front lip of its tray, where feet don't go. **Lowered 2026-12-16** (João: "closer to the ground"), so faces
    show. **No floating labels: the answer is printed on the tray's floor** along its front, like KiP (2026-12-16),
    and players stand behind the print. From the lower camera, players on a front tray can hide a back tray's print. That high angle is the default: **the camera can
    pan to a different angle for gags** (2026-12-05).

## Ghost questions (normal rounds, from Dr.Why, 2026-12-05)
- Sometimes a normal question has **no correct answer**, and you have to flag that.
- **The host warns beforehand** that there might be ghost questions. **The warning can be a dud**: no ghost shows up.

## Bounce-back scoring (normal rounds, from Dr.Why; decided 2026-12-06)
What João liked in Dr.Why that KiP didn't have: a clear way to bounce back. **Wrong answers cost points, and the cost
grows with your score**: a leader who answers wrong is punished hard, a player with few points only a little.
**It's a normal-round rule** (2026-12-06), not used in the special rounds or the finale. Built 2026-12-16 as below;
the numbers are still to be tuned in playtests.

**The formula** (João's idea, 2026-12-13; the numbers and curves are my suggestions, to tune in playtests). Each
question pays two parts:
- **Rank points (absolute)**: a fixed award by your place among the right answers, fastest first (suggestion:
  300, 250, 210, 180, 150, 120, 100, 80). Wrong or no answer: 0.
- **Speed points (relative)**: each player has their own range **⟨lo, hi⟩**, and **the main scaler is your lead over
  the last-place player**: the further ahead, the less you can win and the more you can lose. Suggestion:
  `lead = min(1, (your score − last place's score) / 3000)`, `hi = 500 − 250 × lead`, `lo = −100 − 900 × lead`, so
  last place plays for ⟨−100, 500⟩ and a runaway leader for ⟨−1000, 250⟩.
  - **Answer time places you in that range**: a right answer in the positive part, a wrong one in the negative
    part, further out the faster you answered. It's **not linear** (João's sketch): full weight for the first 0.5 s,
    then a quick drop that flattens out. They're weighting functions, to tailor later.
  - **Right**: `hi × right(t)`, with `right(t) = 1` up to 0.5 s, then `e^(−(t − 0.5) / 7)`, which drops to **near zero**
    at the buzzer (2 s 81%, 5 s 53%, 10 s 26%, 15 s 13%, 20 s 6%).
  - **Wrong**: `lo × wrong(t)`, **less forgiving**: `wrong(t) = 1` up to 0.5 s, then `0.3 + 0.7 × e^(−(t − 0.5) / 8)`
    (2 s 88%, 5 s 70%, 10 s 51%, 15 s 41%, 20 s 36%).
  - Examples: a fast wrong answer (2 s) costs the leader −880 but last place only −88. A slow wrong one (15 s) costs
    last place −41. A fast right answer (2 s) earns the leader +202 and last place +404, plus rank points.
- **Buffs on top** of each question's total: Points Doubler doubles it, negatives included. A Bet adds the bet-on
  player's total, which can be negative. Points Party adds a bonus to everyone who answered right.
  - As built (2026-12-16, my suggested numbers): Doubler adds rank + speed again. The doubler and **each** Points Party add
    place + speed again (João, 2026-12-16): 0 and -60 with a party is another -60 per party. A Bet adds what the bet-on player made **including their buffs but
    before bets**, so bets don't feed on each other; betting on yourself is allowed. Bet and Points Party need 3+
    players, as in KiP.
  - The tally shows each buff as **its own clock**, after place and speed: DOUBLER gold, PARTY violet (at 0 for those
    who answered wrong), BET green with the bet-on player's name ("BET SELF" on yourself). A turn is 0.85 s longer per
    extra clock. **A negative merged total turns its clock red** (João, 2026-12-16).
- **Decided 2026-12-16** (João): **last place is the lowest connected player**, so a dropout on 0 doesn't make
  everyone's range harsh; **no answer costs nothing** (0); **totals can go negative**. Equal answer times share the
  better place (my default).

## Back to the wheel: trapdoors (2026-12-05)
- After the tally, the floor tiles under the players (the answer trays, and the floor where anyone who didn't answer
  stands) **drop open like trapdoors**, and everyone falls through. They land on the wheel stage's platform from above.
- Lots of gag room here (ideas, cosmetic, all optional):
  - Someone hangs on to the edge for a beat, scrambles, and loses their grip.
  - One tray sticks shut; the player hops on it twice, then it drops.
  - A trapdoor seizes (jams). Something or someone (a boxing glove on a spring, a giant broom, the host) shoves the
    players left standing on it into one of the trapdoors that did open.
  - A player is mid-cheer when the floor goes.
  - Landing: one lands on their feet, one face-first, one on top of someone else.

## Special rounds
**Same as KiP** (2026-12-05). KiP's order, 12 rounds: Q1-3, **Linking**, Q4-6, **Sorting**, Q7-9, Pyramid finale.
This matches our 9 questions per game (KiP's fixed pair becomes a varying pick, see below).
- **Linking**: link items from two lists that belong together (KiP: sports teams to cities, characters to catchphrases).
  Each link made brings in new items to choose from. Timed; you score by how many you get right and how fast.
  Our version (2026-12-05): a correctly linked pair **disappears and is shortly replaced** by new items. A **wrong
  link locks you out for a very short moment**, so forcing links by trial and error doesn't pay.
  **Cutoff** (2026-12-05): only a set number of linkages is available; the round ends when they run out (or time does).
- **Sorting** (the name stays): two categories are shown (e.g. artists vs writers), one item at a time appears in the middle, and you
  flick it left or right; the next item appears straight away. **Cutoff** (2026-12-05): only a set number of swipeables is available. It
  runs until time is up or the items run out. **Easter egg** (2026-12-05): once in a while the title card says
  **"Tinder simulator"** instead of Sorting. Scored
  like Linking.
- Both are played by dragging and swiping on the phone. The sources say nothing about what KiP showed on the TV, what
  the characters did, or whether Power Plays applied in these rounds, so the stage is ours to design.
- **Difference from KiP** (2026-12-05): there will be **more than two kinds** of these round separators, and **they
  won't be the same every game**. Linking and Sorting are the first two in the pool. **Two per game, like KiP**
  (after Q3 and after Q6). The two are **picked at random, never the same one twice in a game** (2026-12-05).
- **Pure skill, big swings** (2026-12-05). Like Dr.Why's "perguntas doidas", special rounds are **not affected by
  Power Plays**: no boxes and no debuffs, so only skill counts. And they're **worth enough points to turn the game
  around** in the overall tally.
- **Inspiration for the pool: Dr.Why**, the Portuguese live bar quiz (2026-12-05). Types João named so far:
  - **Inverse round**: you have to pick the *incorrect* answer. **Only 2 options per question**, and it's a **fast
    spree of questions** (2026-12-05). Rapid fire: **more questions, less time each**. **Answers are never revealed**:
    the phone just flashes green or red after each tap, and that's all you learn.
  - **Immortals**: an elimination round. You stay alive as long as you're not the last to answer correctly, i.e. as
    long as you have more points than someone. The one at the bottom is knocked out. Sometimes (not always) a
    knocked-out player can be brought back by being the fastest to answer correctly.
    Runs **until one player is left**: the last one standing wins and **gets a bonus**. **Points keep tallying for
    everyone, the knocked-out players included** (2026-12-05).
  - **Memory** (2026-12-05), as in Dr.Why: **10 numbered pictures** are shown (simple doodles, celebrities, anything),
    then questions about them, e.g. "who was in picture 4?" or "what profession did picture 7 show?".
    The pictures are shown **one by one, about 1 second each** (2026-12-05).
  - **Video memory** (2026-12-05): a video plays (a film clip, a random video, an animated doodle) and you have to
    catch the details. Then come questions about it, e.g. "how many pieces of corn were in the background?" or "what
    breed was the dog that showed up?".
  - **Photo ordering** (2026-12-05): each photo is cut into **4 vertical slices** and only their order is shuffled. You
    put the slices back so the photo looks right. **Only 4 options** (changed from 3, 2026-12-05): the slices are labelled with letters or shapes.
    **Many pictures**, one after another, not just one.
  - Dr.Why's site also lists "perguntas doidas" (crazy questions worth extra points): Golpe de vista (glance),
    Memória Fotográfica (photographic memory), Labirinto (maze), Dr. Bingo; plus multi-answer questions and
    "guess the right sequence" questions. The site doesn't say how the doidas play.
- **TV layout** (2026-12-05): no elaborate sets, since there are many round types. The special-round screen **fills
  the whole TV** over the special-round background; **the characters don't need to be visible** while the round plays.
- Transition: everyone jumps into a ground portal. Gag: one random character floats *up* instead of falling in.

## Pyramid finale
**KiP's version** (from reviews): fastest-finger questions. Players start on the pyramid's steps staggered by their
score going in (more points, higher start). Faster right answers climb more steps. The first to the top wins.

**Our twist** (2026-12-05): a bit of **snakes and ladders**, with **springs, slides and collapsing stairs**.
- They're **random** and **hidden**: a tile's trap or boost is only revealed when the first person steps on it.
- Each one **activates a random number of times**.
- **Power Plays apply, but they're step-dependent** (2026-12-05): you don't pick them. Each step carries its own
  Power Play, assigned at random (João likes the randomness). **On the pyramid they're debuffs only.**
- **Delivery, same mechanic as the question stage** (2026-12-05): landing on a step drops that step's box from the
  sky onto the **arms of the player who landed** (the tosser). They toss it, and the target catches it and holds it
  overhead. **The camera pans** to follow the box being applied.
- **Every step has a box, and you get it every question** (2026-12-06): which debuff it is, is random, but every
  question you get the box of the step you're standing on, whether you climbed or not. **The tosser picks the target on their phone**, like in the
  question stage.
- **Everyone must see what they got** (2026-12-06): after the tosses, either the camera pans quickly across every
  player, or the box art (the meme language in box form) stays readable in a wide shot of the whole pyramid with
  every player holding their boxes. Then **the host pops them all**, as in the question stage.
- **TV-centric** (2026-12-05): everything happens on the TV. **Phones are for answering and for picking who your
  box goes to.**
- **Shape** (2026-12-05): like KiP's, a 3D stepped pyramid shaped like a sloping mountain, wider at the bottom than
  at the top. **Players come up from different angles, each on their own track.**
- **Tiles are shared by height** (2026-12-06): every track has the same hidden tile at the same step. Once anyone
  reveals step 6 as a spring, everyone knows step 6 is a spring on their own track too. **A tile's random number of
  uses is one count shared by all tracks** (2026-12-06), so a spring someone else used up is gone for you. A
  revealed tile keeps its icon until used up, and never shows how many uses are left.
- **Collapses are local**: stairs collapse only on that player's track, not for everyone. Later idea to
  investigate: triggering ramps on other players' tracks.
- **You must get it right** (2026-12-06): a wrong answer doesn't end your turn. The phone flashes red, you're
  shrugged off for a short timeout, and then you can answer again. Rank comes from the order of correct answers, so
  a wrong answer only costs time. **The timeout is 0.7 s, and the TV shows nothing** (2026-12-06): it's between
  you and your phone. **4 options**, the standard format of the question rounds (2026-12-06).
- **Climbing** (2026-12-05): each question, you climb by how you rank against the players still in it, **not 1-to-1**
  with the number of players (with 6 players, 6 steps for the fastest would be too steep for the stage). The worst
  don't climb at all, and the climb is **capped at 4 steps per question**.
- **No going down**, except by a slide (the "snake").
- **Characters are on screen** and you see everything happen: a spring pops out of the ground and hops the player up
  to a higher step; collapsing stairs fold into a ramp and the player slips all the way down.
- **Numbers (2026-12-06), all in custom finale settings so they're easy to tune later:** 15 steps; starts spread
  over the bottom 6 by score; steps per rank with 6 players 4, 3, 2, 1, 1, 0 (fewer players drop rows from the
  bottom); hidden tiles on about 1 step in 4, never on the starts or the top; spring +2 to +4; slide or collapse
  down 2 to 5.
- **Phone between questions**: your step number and, when you have a box, the target picker; otherwise "eyes on the TV".
- **Ending** (2026-12-06): the winner is crowned at the top. **No final standings**: players only care about the
  one winner.
- Storyboard: https://claude.ai/artifact/1wKSuPTg8HGgKvUKJkhjg6

## Debuffs: box delivery

**Debuff sounds: the TV keeps only the ambient, the phone gets the rest** (decided 2026-12-07, from Bomble). The TV
plays a debuff's background sound, the kind that belongs to what's on screen (Bomble's propellers), and nothing that
calls for attention: barks, whistles, stings and the like go to the affected player's phone. The TV will have a lot
going on at once (host, music, the question, every player's debuffs), so it mustn't crowd up. Every debuff follows this.
Happens on the question stage's landing strip, right after everyone lands, **in a close-up on the players only**: the
trays and the question aren't in view, which leaves the whole screen for the chaos. The throws come 1.2 s apart and
fly for 1 s (slowed down, João 2026-12-16). **Once the last box lands, the camera visits each player in turn**, left to
right, about a second each with a quick pan between (face, boxes and all: "see the memes in all their glory"), then
pans back out and the host pops every stack at once. Once everything has been delivered and exploded, the camera pulls back to the players and the question (the read step; the trays only come at time-up,
above).
- **Boxes are big (at least head-sized) and heavy.** The target holds them up and has to balance them; the face stays
  visible below the stack.
0. **Picking happens after the players jump into the portal** (2026-12-05). While they're in transit, a
   **"pick your Power Plays" screen** shows up for a short time, like KiP's Power Play menu, and players choose on their
   phones. It goes away when they land.
   **Until that screen exists** (João, 2026-12-16): every player throws **one random power at a random target** each
   question: a debuff at an opponent; buffs, once built, on themselves; a bet on anyone, themselves included. Debuffs
   given from the PC (`/dev/debuff`) come as boxes from a random other player. In the game now: each box falls in front
   of its thrower, they're thrown one after another 0.8 s apart onto the targets' heads, then every stack pops at
   once. The box front reads the debuff's name, standing in for the meme art. The catapult button (step 3) isn't in
   yet: a player holding boxes still throws.
1. **Boxes drop out of the portal, after the players** (2026-12-05): the boxes come down after everyone has landed.
   **Each box lands in front of its owner** (2026-12-05). Gag: sometimes it lands on top of them. **The box front shows meme art that identifies the debuff**,
   so before the explosion you can read your own stack and see what's coming.
2. Each player throws their box onto the target's head. The target holds it overhead, later boxes
   stack on top, and the target crouches more with each box.
3. A player who is already holding boxes can't throw. A floor button appears next to them, and stepping on
   it catapults their box to the target.
4. At the end, the host explodes all boxes at once, and **each debuff applies its own visible outcome to the
   character** (2026-12-07). Not ink specifically: with many debuffs, ink colours alone get hard to tell apart.
   - **Boxes and conditions never overlap** (2026-12-07): a character holds boxes *or* has conditions, never both.
     The host's button sets off the change: white smoke swallows the box stack, then rolls down until the whole player
     is covered. The boxes vanish inside it, and when the smoke fades the player is revealed already affected.
   - **Conditions combine**: they all have to work on the same character at once. A frozen player still vibrates
     (Big Shak), spins (Dizzy Wizzy) and glitches (Sike!), ice block and all.
   - **Freeze**: the character is encased in ice: a snug, round column (João, 2026-12-16; it was a box), so the
     Nibblers' rats can circle it without cutting into it. **It covers their top half, and each extra stack reaches
     further down: 2 a third of the way up, 3 below the knees, 4 the full column.** On this chibi build, 1 stack only
     catches the head, 2 the arms, 3 everything but the feet, 4 everything. **Only the bones inside are stuck**: as the ice slides down over them, each bone
     it reaches keeps the pose it had, and the rest goes on animating (a head-only freeze still gesticulates). The
     torso can still move and the ice follows the chest, with only a little of its tilt so it stays near upright; a
     full column (4) stands dead straight. Free arms don't go into the ice: hands stop against it. **At ×1 the hands feel out
     the ice**: the arms are too short for its sides, so fists up against its underside (the whole fist stays out of the
     ice), each hand on its own side, roughly mirroring the other, slowly sliding round with a soft lift and touch now and then (feeling it out,
     not banging on it); elbows always bend
     naturally, down and out, never at full stretch. The ice
     is frosted and see-through (no glassy refraction, which gave odd reflections). The frost tint is
     only on the part inside the ice. **Freeze ×3 topples**: top-heavy on little feet, they sway, then the sway builds
     and over they go, forward or back, or sideways where there's room (the row's ends; the lying column would otherwise
     reach the next player's ice), with the free feet
     stepping to catch it and failing. **Once down they stay down** until the ice comes off, feet kicking now and then. **Past 4 stacks (rare)**: a snowy cap
     on top and a little prop, a snowman or an ice sculpture, at random (placeholders made in code; we'll find better
     ones). The rats keep outside the ice only once it's low enough to reach them.
     **On the phone** (2026-12-13): each answer card is in its own block of ice that you **tap to break**, then tap
     again to answer. The ice is see-through enough to read the words (thicker and frostier per stack, never hidden:
     that's Gloop's job) and textured like KiP's (deep patches, frosty rim, upright fracture lines, bubbles), drawn
     fresh per card. **The break is a build-up**: each tap's cracks are bigger than the last (a small star first, a
     web across the whole block just before it goes), the block clouds over and shakes harder, chips fly, the buzz
     lengthens and the tink drops in pitch with a growing crunch; then it shatters. Taps to break, my suggestion: 3 at
     one stack, then 2 more per stack (3, 5, 7, 9).
   - **Phone debuffs stack in layers** (João, 2026-12-13), bottom up: the cards (with **Nibblers'** bites), **Freeze's ice**, **Gloop's goo**,
     **Bomble's bombs** on top of all. With Gloop and Freeze together you rub the goo off first (90% of the card),
     then your taps reach the ice. **Each pass takes off one coat** (João, 2026-12-16): going back over a cleared spot
     takes the next coat, finger still down; no need to lift. **Once you've answered, the bombs go**: nothing
     left to guard (the barks and hum still wait for the question's end).
   - **A debuff lasts one question** (João, 2026-12-13): given between questions (or during one), it lands on the
     player's next question and comes off when that question ends. Bomble's plane shows on the TV, and its dogs bark
     on the phone, from the moment it's given until that question ends. The TV shows the debuffs on the character
     during that question (Nibblers puts rats at their feet).
   - **Gloop**: gloopy green ink.
     **On the phone** (decided 2026-12-07, like KiP): flat green slime **fully covers every answer, even at one
     stack**, and you rub it off with your finger. It's flat, smooth goo with soft ragged edges, not splats.
     **Each extra stack is another coat** to rub through. A touch that moves is a rub; a short touch that doesn't
     move is a tap. **A tap answers a card only once at least 90% of it is wiped clean** (2026-12-13, replacing "you
     don't have to wipe it clean": tapping through the goo allowed blind picks). The wipe is a smooth band, a little
     wider than first built, each finger on its own. **Rubbing is silent** (2026-12-13).
   - **Bomble**: a tiny dog plane circles over the player's head with a nuke strapped under it (models below). On the
     phone, answering works **1 to 1 like KiP's Bomble** (bombs bounce around the answer screen, tap them to blow
     them, get caught and you're timed out briefly). The bouncing bombs on the phone are the **same dog planes with the
     nuke strapped under them** as on the TV (decided 2026-12-07), so the phone and the TV match.
     **The phone's Bomble screen** (2026-12-07, `client/phone/bomble.ts`, try it at `/phone-lab.html`): **just the
     bombs** fly over the answer screen as an overlay (the dog planes stay on the TV), more as Bombles stack (1 → 4 bombs, 2 → 6, 3 → 8, 4 → 9,
     5 → 10, to tune; one dog barking per Bomble), nose first,
     slowly turning round their length. When the player gets to the question they're **already there**, at random
     spots and already flying (no drop-in; João, 2026-12-07). They fly in semi-straight lines (the heading drifts a little): some bounce off the screen's edges for a
     while, some cross from one side to the other, or top to bottom, or bottom to top, then come back on another
     pass. Touch one and it blows up (a boom, the whizzbang's end) and the touch doesn't reach the answer underneath. A
     finger that slides into one while pressed (rubbing Gloop off, say) sets it off too (2026-12-07);
     **the timeout stops everything** (2026-12-07): a dimmed cover with a countdown blocks answering and rubbing
     Gloop off, a rub already going included, and the phone buzzes where it can;
     it flies back in from an edge 3 s later. The timeout is the game's to set (the lab uses 2 s). Drawn in 3D with the TV's own
     nuke at three-quarters of the screen's resolution, smoothed. Landscape, like every phone screen. When it goes
     into the real phone flow, load it (and three.js) only when a player gets Bomble.
     With more than one plane on a player, each gets its own colour (pink, then blue, yellow, green, purple).
     **The drop** (decided 2026-12-07; since 2026-12-16 as the answers show on the phones, not before the read):
     every plane climbs for 0.6 s to a height still
     well in view, lets go of its nuke at the top, and the nuke falls tipping nose-down and shrinks away into the
     player, about 0.75 s, which is when the bombs land on their phone screen. It's all over in about 1.4 s. The planes
     then settle back down and keep circling, lighter, through the walk to the trays.
     **The dogs are heard only while the TV shows them carrying their nukes** (João, 2026-12-16): on the phone, the
     barks and hum start when the box pops and stop at the drop, and nothing after (the question's end stays silent).
     On the TV the propellers turn down to about a third after the drop. (`dropBombs`; the
     question box covers the top of the TV picture, so check the climb height once Bomble is in the game.)
     **Sounds** (`client/bomble-sounds.ts`), all CC0 from Freesound, in `client/public/sounds/` (Freesound's HQ
     previews). **The TV plays only the propellers; the barks and the whistle are on the phone**, so the TV doesn't
     get crowded (the rule for every debuff, below).
     - **Propeller** (TV, and on the phone too): "Cartoon Propeller (Loop) Small and Fast" by Mish7913
       ([741363](https://freesound.org/people/Mish7913/sounds/741363/)). On the TV, one quiet loop per plane, higher
       as it dives, lower as it climbs, louder on the near side of the circle. On the phone, one loop per Bomble the
       player has, stacked, each a little off the others' pitch, **only while the dogs
       bark** (from the pop to the drop): it fades out as the bombs fall.
     - **Barks** (phone), derpy and happy, a bit quieter than the hum's peaks: "Small Dog Barking and Sneezing" by
       bowlingballout ([678970](https://freesound.org/people/bowlingballout/sounds/678970/)) and "Small dog bark" by
       giddster ([484297](https://freesound.org/people/giddster/sounds/484297/)). **One dog, one voice**: each dog
       keeps one of the two samples (alternating) at its own pitch. The long clip is cut into barks by loudness as it
       loads and plays strips of 2-3 in a row (pauses and all, up to 2.5 s), pitched up about 25%. The short one is a
       single bark, so it's varied every time: one to three yaps in a row, each at its own pitch, length, loudness
       and spacing, now and then a long low one. Most dogs bark as they arrive, then about every 10 s a dog, **only before the
       question**: from Bomble landing until the bombs drop, never while answering. One bark at a time: a dog that
       wants to bark waits its turn, for up to 4 s.
     - **Whistle** (phone): the falling end of "Whizzbang Drop" by SvennSound
       ([434739](https://freesound.org/people/SvennSound/sounds/434739/)), cut off before the boom, quickened; it
       plays as the bombs drop onto the screen.
     - **Nothing muffles a bark**: the hum and whistle dip to a fifth while a dog barks, then come back.
   - **Nibblers**: a low-poly rat built in code (`client/tv/rats.ts`; the Quaternius Rat picked on 2026-12-07 was never
     downloaded). Rigid, no bones: only the whole rat moves (waddles, hops, tips), funny in its lack of effort.
     **On the TV** (João picked "Derpy conga", 2026-12-16, from five tried at `/rats.html`, dev only): rats at the
     player's feet, 1 + stacks of them, from the read step to time-up. Mostly each rat for itself: its own pace and
     way round the feet, its own stops, and its own interest in the player, which drifts (keen ones chew the shoe or
     sit up and stare, bored ones hang further out and look elsewhere). Random spread round the feet, never on top of
     each other. Strays hop off for a nibble of their own, startled hops, and the odd one tips over. Every 8-14 s they
     fall into a herd for 5-9 s: one slow waddling train round the feet that stops to all turn in and nibble, reverses
     and bumps (the bumped rat tips over). At time-up they scatter every which way in frantic hops and are gone in
     under a second. The read shot was lowered to keep the floor round the feet in view.
     **On the phone** (2026-12-13, my suggestions to confirm): the letters are **already eaten when the question
     shows** (eaten live, fast readers would beat the rats), each gap left with a few crumbs. Spaces stay, so word
     lengths still show, and **every word keeps at least one letter**. Share eaten: 30% at one stack, then 45%, 55%,
     65%. **The rats are caught in the act** (João, 2026-12-13): as the question shows, big rats **seen from above**
     (**4 at one stack, then 3 more per stack**, my suggestion) are caught **at random spots** and bolt off **the instant the question is revealed**, **in random
     directions**, zigzagging in a panic: chaotic, and gone in about half a second. It's the bottom layer: the bites are on the card itself, under Freeze's ice and Gloop's goo.
   - **Bomble's model** (2026-12-07): our own, built in code (`nuke()` in `client/tv/effects.ts`), so no licence or
     credit needed. A fat, almost round olive body, a red nose, a hazard-yellow band with radiation signs, and four fins
     in a square box stabilizer (slightly oversized fins, and the body a touch longer than round). Hangs nose-down
     from the top of the tail. **Hitbox later = the body only, never the fins** (`hull` from `nuke()`).
   - **Bomble's delivery** (2026-12-07): the plane spawns from the box. When the host pops it, a tiny plane (about the
     nuke's size) bursts out of the smoke with the nuke strapped flat under its belly, lying along it, nose forward.
     It climbs to just over the player's head and circles there in a tight loop, swooping up and down twice a lap with
     its bank coming and going (so the TV sees its belly, top and sides), propeller spinning, wobbling under the weight,
     for as long as Bomble lasts. **Each Bomble stack adds another dog plane**, all sharing the circle, spread evenly round
     it. When Bomble ends they spiral off and away. The plane is "Dog in plane" by Nikki Morin, used as is
     ([poly.pizza](https://poly.pizza/m/6Y6MQye_n1h), CC BY 3.0, **credit needed**), at `client/public/models/DogPlane.glb`.
Deliberately **not** Jay Jay the Jet Plane (copyrighted kids' TV
     character), just the same joke. The nuke is inspired by "Nuclear Bomb Stylized" by Sir Erdees on Sketchfab, but
     nothing taken from it.
   The effects then apply on phones.
- Throws are staggered **1 s apart** (to be tuned).
- Box size has to keep the meme readable on the TV. The victim's phone also shows their incoming stack
  at full size, **watermarked with each sender's face** (their mask selfie), for maximum troll.
- **Debuff cap per player**: a fixed number, set very high to start, then tuned.
- Memes: real memes are fine for the private pilot with friends. Licensing gets revisited before any public release.
- Needs: an "arms up, holding" pose (small Blender job, or IK on the arms), and a crouch blended by box count.

## Debuff catalogue: the KiP / Decades Power Plays (baseline; ours get added later)
KiP scores multiple-choice answers by **speed as well as correctness**, so a debuff that only slows you down
still costs points. ✔ = documented in reviews or trophy guides.

| Power Play | Game | Receiver | Issuer | What it does to answering |
|---|---|---|---|---|
| **Freeze** ✔ | KiP | Answers are encased in ice. Tap repeatedly to break all of it before answering | Picks the target | Costs time |
| **Gloop** ✔ | KiP | Answers are hidden under slime. Wipe/rub the screen clean to read them | Picks the target | Costs time. Partial wiping risks misreading |
| **Bomble** ✔ | KiP | Bombs bounce around the answer screen. Tap the bombles to blow them before answering. Getting caught by one gives a short time-out | Picks the target | Costs time, plus a penalty |
| **Nibblers** ✔ | KiP | Critters eat random letters out of every answer | Picks the target | Hurts **correctness**: you must guess the words. Stacks (2 Nibblers = more letters gone) |
| **Double Trouble** ✔ | both | Gets two hazards at once (e.g. Freeze + Gloop) | Rarer pick, counts as 2 | Both effects stack |
| **Bet** ✔ (3+ players) | both | No effect on the person bet on | Bets on another player. **Ours:** the bettor also gets the points that player earned on the question. The bettor's own answer scores separately | None. It's a side wager |
| **Points Party** ✔ (3+ players, disco ball) | both | Everyone who answers correctly gets bonus points. Anyone wrong misses out | Throws a party for the table | None. It rewards correct answers and highlights who misses |
| **Points Doubler** ✔ | Decades | n/a (played on yourself) | Doubles own points if they answer correctly | Self-buff. Pure risk/reward |
| **50/50** ✔ | Decades | n/a (played on yourself) | Removes 2 wrong answers from own screen | Self-buff. Better odds |
| **Power Pick** ✔ | both | Everyone | Once per game: forces the next topic door | Replaced by our wheel powers |

From *Decades* we keep only Points Doubler and 50/50. Zipper, Millennium Bug, Disco Inferno, Lockdown and
Letter Scatter are dropped.

### João's debuffs (candidates, 2026-12-07; names to come)
All of these run on the victim's phone: the server says which debuffs apply, and the phone renders them and
reports the answer as usual. The server stays the referee for timing.
- **Dizzy Wizzy** (named 2026-12-07): when the answer window opens, the phone picks a random target orientation within x degrees of
  how it's being held. The answers are out of focus and **sharpen as you get closer** to the target, so they may
  become readable before you're exactly there.
  - **Like a privacy screen protector, but at a random angle** (João, 2026-12-07).
  - Target on **all three axes** (roll, tilt and yaw), up to about **30°** from the starting pose. People start
    from a fairly neutral grip, so that leaves plenty of room before the phone flips to portrait, and a flip
    is a funny consequence anyway.
  - **Sharp eyes escape faster**: reading it early, before you're exactly lined up, is the intended skill.
  - **Stacking**: each extra box widens the range of possible angles.
  - **On the character**: wobbly, like someone who just spun round too many times, floating and slowly spinning,
    one more roll axis per box. Meme: very dizzy SpongeBob.
  - **Go/no-go**: drop it straight away if (1) the tilt sensor can't be reached, or (2) it can't be read fast
    enough for the focus effect to feel live. On (2): phones normally report orientation about 60 times a second,
    which should be plenty, but it gets checked on real phones along with the HTTPS question.
- **Trade Offer** (named 2026-12-07; attacks confidence): each box gives a chance that **your points for the question go to
  another player instead, and theirs to you**. **The chance per box shrinks** (2026-12-07): the first box is
  around 40%, the second adds about 10%, the third a few more, and so on (to be tuned). It never reaches 100%.
  - **Meme**: the "Trade Offer" meme on the box front: "i receive: your points / you receive: my points".
    It won't be readable at box size, but the picture is recognisable.
  - **Never 100% sure** (João, 2026-12-07): the cap is deliberate. A player is never fully certain they're answering
    for themselves. That's the game: you could answer wrong on purpose to sink someone and end up sinking yourself,
    or ignore it and just try to score.
  - **Swap partner: a random player**, not the sender.
  - **Penalties move too**: answer wrong on behalf of someone far ahead, and they get hit hard (bounce-back).
  - **Two-way** (2026-12-07): when it fires, you and a random other player swap results for that question.
  - **Revealed in the tally, like Bet**: the score change floats from one player's score readout to the other's;
    when two cross, one flies over and the other dips under so they don't clash. Totals only update once it arrives,
    so the starting scores give nothing away.
  - **One roll per question**: each box only raises the chance that it fires.
  - **Two Trade Offers firing in the same question** (rare): they resolve in a random order.
  - **In the finale too**: it swaps step gains **after the normal climb has resolved**, shown with the pyramid's own
    springs (up) and slides (down). There's no Bet on the pyramid, and otherwise it stays free of buffs.
    The swap is worked out first, then the springs and slides play it.
  - The pyramid needs **no halogen step numbers** (2026-12-07): steps are easy to read as they are.
  - **When it fires, the Trade Offer meme shows on both affected players' phones.** The character's visible
    outcome on the TV is left for the art pass.
  - **Walk to the right tray** (as in KiP, 2026-12-07): everyone with a Bet or a Trade Offer walks over to the right
    tray if they aren't already on it, to resolve it there, even if the bet is on the wrong person or the trade
    won't go off.
  - **Order in the tally** (2026-12-07): Trade Offer, then Points Party, then Bet. A Bet pays out on the bet-on
    player's points as they stand after any trade.
  - **Bets can lose** (2026-12-07): bet on someone who loses points (bounce-back) and you lose that much too.
  - **Points Party is its own little event** in the tally, with disco lights and music.
  - **The score strip keeps a fixed order** after the count-up; no re-sorting by rank.
- **Sike!** (named 2026-12-07; glitch theme): an extra answer only the victim sees, overlaid on top of a real one.
  Tapping it doesn't count as a guess: the box glitches out and reveals the real answer behind it.
  - **Lands anywhere**, including over the right answer, and **several can stack on the same square** (each tap
    peels one off).
  - **Sharp eyes**: knowing the answer with confidence, so you can tell that the right one isn't visible, or spot it.
  - **Ghost questions**: nothing different. It just adds tension.
  - **Phone only**: the TV doesn't show the fakes. The players tell the story themselves.
  - **On the character**: the body crashes and fades like a glitching hologram, using the same effect as a fake
    answer vanishing when tapped. Might be hard to build.
  - **Meme**: the Splatoon "Woomy in the wall" glitch.
- **Big Shak** (named 2026-12-07): you have to shake the phone hard enough before you can answer.
  - **A meter you fill** by shaking. **More boxes, more shaking** to fill it.
  - **Go/no-go**: dropped too if the motion sensor can't be reached.
  - **On the character**: it vibrates.
  - **Meme**: vibrating Elmo.
  - **Easter egg**: a "Man's Not Hot" reference (2026-12-07). What it does is still to decide.
  - **On the phone it's a temperature dial** (2026-12-07). Until it's full, the answer buttons can't be pressed.
  - **The fill is mostly shaking time**, cut slightly for consistent, intense shaking. That way a phone with a more
    responsive sensor doesn't break the gimmick. The amounts get tuned later, including for the finale.
- Build note for the two sensor debuffs: the tilt and motion sensors are **only available on HTTPS pages**, and
  iPhones also need a one-time "allow motion" tap. The server now also serves HTTPS on port 3443 (2026-12-07,
  `server/lan-cert.ts`: a self-signed certificate, so phones warn once). The phone lab had a "Test tilt" button for the two
  go/no-go checks (can the sensor be read, how many updates a second); it was dropped from the lab on 2026-12-13 and
  is in git history (97d17b1) when the sensor debuffs come up.


**How each kind is delivered**
- **Debuffs** (Freeze, Gloop, Bomble, Nibblers, Double Trouble): thrown onto the target's head and stacked (see above).
- **Buffs** (Points Doubler, 50/50, Bet): buff boxes are things the player **stands on top of** (2026-12-05), not
  carried like debuffs.
- **Bet**: who you bet on **stays hidden** until the right answer is revealed. During the points tally, the
  bettor pulls out a copy of that player's mask, and that player's points for the question get added to the
  bettor's total too.
  - Default (most of the time): the bettor holds the mask up like a cardboard sign.
  - Rare, very short variants. If the bet-on player got it wrong: break it, trample it, or toss it at its owner.
    If they got it right: kiss it, twirl with it, or put it on a body pillow and hug it.
  - These play **only while the points are being added**. The mask and any prop (the body pillow) pop out of
    existence the moment the tally finishes.
- **Points Party**: the exception. The box is thrown into the air, opens to reveal a disco ball, and the ball hangs from
  an invisible ceiling. Several Points Parties hang side by side as a row centred over the stage.

How they were given out: each question you pick 1 of 3 random Power Plays, then pick a target. Every hazard
stacks, players who are behind are more likely to get Double Trouble, and Power Plays do nothing in 2-player
games. *Decades* lets each Power Play be switched off in the settings.

## Gags (cosmetic)
- Special animations are granted at random now and then, and can be used in dead time. Example: walk up,
  cough, pull a blaster, shoot. The victim is flung off-screen, their mask stays behind, and they run back
  and pick it up. The run-back can overlap the next question.
- They play on the player's own character, in parallel. A two-character gag locks its target until it ends.
- **Cliff push** (idea 2026-12-05): when the wheel opens into the portal, everyone walks towards it and has to jump the
  gap on the way. One character hesitates at the edge of the gap and looks down, and the player holding the gag shoves them in.
  Cartoon style, the victim hangs in mid-air for a beat, looks down, then drops all at once. Their mask stays behind,
  hanging where their face was, and drifts slowly back to the platform. Everyone else jumps the gap and into the portal. Then
  the ghost rises out of the ground, trudges over, sadly picks the mask back up, jumps the gap, and dives in last. They have their body
  back by the time everyone lands on the question stage.
  - Build notes: the mask detaches from the head bone into world space (it's already its own mesh). The ghost is the
    same character with a pale, see-through material and a bob. Sad needs no new clips: a walk slowed to about 0.6x for the
    trudge, `PickUp` for the mask, then a slump (e.g. `Sit_Floor_Down`, or `Interact` slowed down). The hesitate-and-look-down
    needs no clip either: stop at the edge and tilt the head bone down in code. The shove is `Unarmed_Melee_Attack_Punch_A`.
  - **Where:** the gap on the path from the players' platform to the wheel portal, which only opens for this gag (see Topic wheel).
  - **Timing:** a deliberate exception to "no waiting": when the gag fires, the server holds the pick stage a few
    extra seconds (fixed, capped, to be tuned) so the ghost makes it in. Gameplay is untouched: nobody's answer time
    changes, and the next question starts with everyone solid.

## Other ideas
- 8–16+ players, teams, and an audience mode where extra phones vote or heckle.
- More challenge types: estimation slider, ordering/timeline, picture questions.
- Power intensity setting (off / mild / chaos), following feedback on *Decades*.
- The Pyramid finale stays as the signature, with the climb shown on the TV.
- Remote play: the same room code over the internet.
- A pack editor + import (CSV/JSON), with community packs living in the repo.
- (Future) The host can also be a player.

## How simultaneous powers stay robust
- The server keeps the wheel as a simulation (angle, speed, direction, wedged, chunks) and runs on one event
  loop. Messages are handled one at a time in arrival order, so two powers can never apply "at once".
- Each power is a one-use token with an ID. The server checks the phase, that the player owns the token, that it
  hasn't been used, and that it arrived before the cutoff (by server clock). Then it marks it used and applies it.
  A duplicate tap or a late tap gets rejected ("too late!").
- Each change is broadcast with a sequence number, and the TV animates in that order. A short on-screen log
  ("Ana inverted! Rui inverted it back!") makes the chaos readable.
- A short lock (~0.3 s) before the stop lets the last effect be seen on screen.

## Host: Caine, the glitchy robot game master (2026-12-06)
**Name: Caine** (João, 2026-12-07). **Vibe** (João): lean into a **robot, glitchy, AI game-master** feel. It
flies, it's clearly special, and the doors, portals and trapdoors are its doing. **Personality: a lovable idiot**
(2026-12-07), always floating around. The model and look are our own (the KayKit mannequin), not the show's.
Before any public release, revisit the name: with this role and vibe it's an obvious nod to *The Amazing Digital
Circus* (Glitch Productions).

**Model**: the KayKit mannequin (shipped as "Manny"), **used as is** (blue and orange, drawn smile, robot joints), regular size.
- Source: KayKit Character Animations 1.1, free, CC0: `Mannequin Character/characters/Mannequin_Medium.glb` plus one
  texture atlas (colour swatches, the smile, a "HELLO my name is Manny" name-tag). Not the big one (Rig_Large).
- No animations of its own; its 21 bones all exist, by name, in our Knight, so the Knight's and the pack's Rig_Medium
  animations both drive it. Head mesh `Mannequin_Medium_Head`, which the selfie-mask code already finds.
- Its body is **separate meshes per limb** (head, body, arms, legs), which the limb-scatter gag below relies on.
- Options storyboard (now superseded by Manny): https://claude.ai/artifact/Wai8svFMuvVGpUhU1QNzN1
- Suggestion, to confirm: no player colour matches Caine's blue and orange. The texture's name tag says "Manny";
  editing it to read "Caine" is a one-image change.

**Signature effects**: a **blue levitation glow** (haze plus a few particles from the feet), and **glitches**
(rainbow pixel blocks, a jittery flicker).

**Animation uses** (João, 2026-12-06):
- **Levitating**: `Jump_Full_Long` has a moment that already looks like flying. Hold that pose, add the blue glow and
  foot particles, and that's the levitation setup.
- **Moving through the air**: the advanced-movement clips (dodges, strafes, crawling, sneaking, walking backwards)
  start air movement in a given direction. All of them except the forward runs.
- **Entrances**:
  - `Spawn_Air` plus growing from small to full size, sometimes with rainbow pixel glitches.
  - `Spawn_Ground`, with the same glitched pixels.
  - `Skeletons_Awaken_Floor`: limbs spread far apart and slowed down, with blue light at the ends giving off the
    levitating blue haze, then the host forms in the air.
- **Exit gag**: `EXPERIMENTAL_Medium_Transform` slowed down, hold the host at the big size for a while, then pop him
  out of existence with a glitch.
- **Gags**: `T-Pose`, floating across the screen while rotating; air push-ups (`Push_Ups`) and sit-ups (`Sit_Ups`)
  while levitating.
- **Jobs**: `Throw` sometimes, when a player needs pushing into a trapdoor. `Use_Item` is the "press the button on
  the radio" trigger.
- Also useful: `Ranged_Magic_Summon`, `Ranged_Magic_Spellcasting`, `Ranged_Magic_Raise` (conjuring doors and
  portals), `Waving`, `Cheering`.

**Between jobs** (2026-12-07): Caine just floats around, being an idiot.

## Open questions
- Score readouts in the tally (needed for Trade Offer and Bet): not KiP's balloons; **early digital readouts in
  halogen yellow** (João chose the full alarm clocks, 2026-12-16). **The tally as built (João, 2026-12-16):**
  - **One player at a time, highest points this question first** (no answer: skipped). The camera moves in on them
    along the same line as the trays shot (same angle, not too close), and doesn't move at all when they're on the
    same tray as the last one or the one behind it.
  - **Each part of the points is its own clock, popping in one at a time, place first**: place (absolute) in a
    white case, then speed (relative) in a black one stacked on top. Both always show, even at 0. Each **counts up
    from zero a flip at a time**, with a click per flip (relay / flap-card sound; placeholder made in code, the real
    sound to be picked later).
  - **The clocks merge over the head**: speed drops onto place and they become one cream "points" clock, with a clunk.
    It stays there; a penalty blinks twice.
  - **When everyone's done**, the camera goes back to the trays and **every clock drops into its score at the same
    time**, and the totals count.
  - **Seven segments only**: digits as a real seven-segment display draws them, all seven per digit with the unlit
    ones faint; a minus is the middle bar, and there's no plus.
  - **The strip**: each player's name and score are one unit, a dark display case edged in their colour with the name
    inside above the digits.
  - The clocks have no feet, sit just over the name tag, and crowded ones stack in rows. The question fades back.
  - Timing: 2.9 s a player, then 3 s to drop and count (`tallyMs` in `shared/protocol.ts`). **Each question's result prints hovering over its character's head, in a 3D
  vintage digital alarm-clock case** (light case, dark window behind the digits), then moves over and **stacks on
  the score** before the count-up (2026-12-07). Storyboard (other suggestions to confirm):
  https://claude.ai/artifact/5wa3FfrUMPk3qdeuYHwHaz
- Our own debuffs: four candidates so far (see "João's debuffs"): Dizzy Wizzy, Trade Offer,
  Sike! and Big Shak; more to come; more to come.
- KiP's debuffs and buffs (Freeze, Gloop, Bomble, Nibblers, Double Trouble, Points Doubler, 50/50, Bet, Points
  Party): give each a new name and a meme (João, 2026-12-07).
  - 50/50's meme: Morpheus offering the red pill and the blue pill (The Matrix).
  - Freeze's meme: "freezing cold".
  - Nibblers' meme: the rat with a gun next to a computer.
  - Gloop's meme: a Nickelodeon green-slime moment (someone getting slimed); which one exactly is still open.
  - Bomble's meme: the "akshually" Osama bin Laden meme. Pilot only: swap it before any public release.
  - Points Party's meme: DiCaprio raising his glass (The Great Gatsby toast).
  - Bet's meme: "Joe Bart gamble" (João's name for it; pin down the exact image).
  - Points Doubler's meme: Obama awarding a medal to himself. **It doubles penalties too** (2026-12-07): with
    bounce-back scoring, a wrong answer costs you double. A real gamble.
- **Double Trouble has no box of its own** (2026-12-07): it tosses two boxes, any random combination of two
  debuffs. Later, the stronger debuffs may get lower spawn rates, with **players further behind getting better
  odds, as in Mario Kart**.
