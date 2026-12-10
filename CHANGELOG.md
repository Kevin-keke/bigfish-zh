# pikku

## 1.0.5

### Patch Changes

- e2a2a7e: Bigfish is told of the day's thing as a day's making done, and not as a limit of one a day. Once it is made, every turn says what was made today, by name, wherever Bigfish is, so Bigfish no longer walks to the Shed with a new idea to find the workbench put away. A later idea is told as one that keeps until tomorrow, and if Bigfish asks for a second thing all the same, the diary says Bigfish came to the workbench with another idea and kept it for tomorrow.
- 5c9cfae: A round button at the bottom right of the island, with GitHub's mark on it, opens Bigfish's code in a new tab. On a phone it is under the heart, as the last of the buttons down the side.
- 950f863: A post on X that calls anyone besides Bigfish is now let go at the door, an answer to Bigfish included. X sends an answer to everyone the post it answers called, so a stranger could have had Bigfish write to accounts that never wrote to it, or to someone who had asked Bigfish to stop, by naming them beside Bigfish. An answer now reaches the one who wrote and nobody else.
- 2173da6: The rabbits, frogs, birds and fish have far more to be seen doing. There were four things for each kind, so Bigfish was told the same few over and over. Now 212 are written, some of them for one lot alone, and what Bigfish is told after sitting with them goes by the rain, the heat and the wind, the ends of the day, the dark and the moon, and for the fish the tide. A lot is not seen doing the same thing twice close together.
- 150ff12: Bigfish can have an account on X. Given one, Bigfish carries a small phone and can write a post of its own or answer someone who wrote to it there, in its own words, wherever it is on the island. A post is one line with no web address that calls nobody, it is checked before it goes, and it is sent once. What is written to Bigfish is read every quarter of an hour, sifted, tidied, checked and shown to the judge of gifts before Bigfish hears of any of it, and someone who asks Bigfish to stop is not answered again. Bigfish writes three posts and a hundred answers a day at most.
  
  It is off until whoever runs Bigfish sets `X_HANDLE` and the app's two keys, `X_CLIENT_ID` and `X_CLIENT_SECRET`, and signs Bigfish in from the admin page, which has a part for X. A Bigfish without an account is told nothing of X. The docs have two new pages: A name on X, and Giving Bigfish a name on X.

## 1.0.4

### Patch Changes

- e651a4c: `GET /api/diary` no longer answers with today's diary for a `day` that is not a day. `?day=abc`, `?day=0` and `?day=1.5` are now a `404`, as a day that has not come yet is.
- ceb77d2: A gift could be taken out of the letterbox in the moment between being written down and its picture being stored, and be looked at with no picture there. Nothing is looked at now while a picture is on its way.
- e651a4c: Something an admin makes happen is turned away whole if it runs to more than 200 characters, with a `422` and `why: "long"`. It used to be cut at a word and given an ellipsis, and told to Bigfish as something its admin never wrote.
- ceb77d2: A visitor's name is told to Bigfish in the middle of a sentence, outside any quotation marks. Full stops, question marks, exclamation marks, colons and semicolons are now taken out of a name, so `Dr. Sam` is told as `Dr Sam`, and no name can end that sentence and begin one of its own.
- f8e0c95: A day whose last sleep went by while Bigfish was paused, or with the day's money spent, is now gone over once Bigfish is up again. Going over a day costs money, so it waited, and then nothing ever came back to it: the day was never remembered. Only the latest day that was missed is gone over, and only if no later day has been since.
- e84b32c: A page that keeps up with the island no longer slips back to an older answer. A slow answer could come in after the answer to a later asking and be shown over it, so the diary dropped its newest lines until it next asked.
- e575018: A page left open for days goes on moving smoothly. The swell, the wind, the stars' twinkle, the heat's shimmer and the wings were timed by a number that only grew, which a graphics card keeps more coarsely the bigger it gets, so after a day or two they moved in steps. The time they go by now begins again every twelve hours.
- c6205c2: A picture left for Bigfish is turned away if a fill byte, or a mark that stands alone, is where one of its parts should begin. It was read as a part with a length, which could carry what the cleaning was there to take out past it.
- f8e0c95: A question Bigfish comes back to on the very day it was due to be let go is kept. Questions long off Bigfish's mind were let go before the day's own thoughts were counted, so a return on the last day came too late.
- 2d273bd: A try that was turned away at the door can no longer be removed as if it were a gift. `gifts` lists such tries with their IDs, and removing one marked it as a gift that had been left, which used up its visitor's gift for the day, and one of their address's three. It is now answered `409`, with `why: "refused"`: nothing of it is on the island to remove.
- 01ecbd5: A turn that runs out of time is over for good. If the 25 seconds ran out while Bigfish's words were being checked, the turn was saved as a blank moment and then went on to act and was saved a second time, as a turn that had worked. Now nothing more is done once its time is up.
  
  What earlier turns cost is no longer lost with it. A turn's cost is read during the turn after, and when that one ran out of time the figure was thrown away, so the day's spending and the admin's figures ran low. It is now kept and passed on with the next turn, and a turn cut short after it had begun is still counted.
- ceb77d2: Bigfish was told to wait before a wander whenever a turn about the place had been taken lately, even where the wander would have led out to a landmark, which needs no rest. A wander that leads somewhere is now told as ready.
- ceb77d2: A request whose IPv4 address arrives written inside an IPv6 one, as `::ffff:203.0.113.7` is, is now counted as coming from that IPv4 address. Every such request used to be counted as coming from the same place, so they shared one limit and one day's gifts between them.
- 4ffa497: The picture gets as sharp as the screen it is on. How sharp it might get was fixed by the screen the page opened on, so a page dragged to a sharper screen stayed soft until it was loaded again.
- e575018: With reduced motion turned on, the flag and the washing come to rest and hang. They used to go on waving for a couple of minutes after it was turned on and then snap straight, and with it on from the start they stuck straight out.
- 0e3bc57: Each page of the docs is dated by when it last changed. A deploy fetched only the newest commit, so every page was dated by the release.
- 2a8d8b7: Pressing Escape to give up a word half written, as when typing Japanese, Chinese or Korean, no longer shuts the page it is being typed on.
- f8e0c95: Two small fixes to what Bigfish is told. A request turned away for running long now says the length that is allowed, "80 characters or fewer", where it said "under 80" of a length that 80 itself met. And a line cut to length is no longer cut through the middle of an emoji, which left half a character at its end.
- e84b32c: The diary can be read on a browser a few years old. A link to something Bigfish read was checked with something those browsers have not got, so any day with a link in it could not be shown at all.
- ceb77d2: A note is told to Bigfish inside double quotation marks, so every such mark in it is made a plain single one. Marks that are only drawn like them got through: the double prime, the ditto mark and a few printers' ornaments, and two single marks side by side. Those are made plain too, so no note can look as though its quotation had ended.
- ceb77d2: When a turn has several pieces of news, each is now told to Bigfish on a line of its own. They used to run on after one another, so where one ended rested on how it was punctuated, and some of it is written by visitors and by the models that read for Bigfish.
- f8e0c95: News is no longer told twice to a mind that begins a new session after a failed turn. The turn that failed had already noted the news under what the day had held, and the next turn told it again there as well as under what was new.
- 2d273bd: What Bigfish reads on the web is kept with no web addresses in what it is called. They were taken out of its summary and not out of its title.
- eafefcc: Running your own Bigfish needs Node.js 22.23.4 or newer, which is what the tools underneath ask for. The docs said 22.22, and `package.json` now states the floor.
- 4410ec3: Resuming Bigfish on a day whose money is spent no longer leaves Bigfish asleep for a month. The resume did nothing, and the sleep the pause had begun ran on to its far end. Bigfish now stays in bed until the first waking after the spending day ends, and gets up then.
- 2d74c40: Running your own: the world on your machine takes its settings from `.dev.vars` and nowhere else. With no `.dev.vars`, Wrangler fell back to a `.env` file and to the shell, so a key meant for something else could start the real mind and spend money. `bun run dev` and `bun run preview` now turn that off.
- 2a8d8b7: On a phone, sound that was on last time could stay silent after the first tap and need a second. A tap is a finger put down and lifted, and a phone only lets a page make a noise at the lift, so the sound that began to start as the finger went down is now let go when it lifts.
- e84b32c: Sound tries again when what makes it never arrives. The sounds are made by a script fetched on its own, and in a tab left open while the site changed that script could be gone: the island stayed silent with the switch on, and nothing tried again. The next click, tap or key now starts afresh.
- e651a4c: The admin commands say what is wrong in a plain line. A mistyped flag, a flag with nothing after it and a sentence that begins with a dash each ended in a stack trace, and `--to localhost:8787` in "null is not asked". A sentence that begins with a dash goes after `--`.
- e84b32c: The admin page says so when it can no longer reach the island. It went on showing what it last heard, "Last tick: just now" included, with nothing to say the island had stopped answering.
- e575018: The camera keeps over the sea at high tide as it does at low: tipped right down at the water's edge, it used to sit at the surface. It also stops a degree short of looking straight down, where swinging it turned the picture in jerks.
- 17d228b: What Bigfish is told of the evening is what the picture shows. A look round went by the clock's dusk and night, so from five the rabbits and birds had "gone to ground" and from half past seven it was dark with the stars out, while anyone watching saw the sun up and the animals about for another hour or more. The lamps, the dark, the stars and the animals that sleep now keep one set of hours, which the picture and a look round both go by.
  
  A watch after the rabbits or the birds have settled is told something of them asleep, not something they do by day. And the stars fade over the hour before sunrise: most of them used to go out in one frame at 5:12.
- e575018: The fish keep their shadows on the seabed while the sea is mirroring the island. The mirror's picture is drawn without them, and the frame's shadows used to be drawn with it.
- 2d273bd: The gallery says how many things Bigfish has made in all. It shows the latest 60, and it counted only what it showed, so it would have said "60 things so far" for good. It now counts all of them, and says so when only the latest are shown. `GET /api/gallery` answers with a `total` beside `things`.
- 2d273bd: Five fixes to the gifts page and its form. It no longer says how many more you may leave today while Bigfish is not taking gifts. It says it is looking, or that it could not look, where it used to say "You have not left anything yet" before it knew. A note with room for one more character has "1 character left". A visitor who has left all they may is told to try again in a day, not to come back tomorrow, as the count runs over a day and not to midnight. And when two pictures are chosen one after the other, the one sent is the one chosen last, where a big first picture could finish being made smaller after a small second one and take its place.
- 3e4b954: What Bigfish is told of three places now matches the picture. The Shed is a shed with a tiled roof, open at the front, and not a tin one, with its woodpile at one end. The Cafe has a table out the front, not tables. And the tea-trees of the Hollow stand in a ring round the camp, where they were said to lean in over it.
- 4ffa497: In development, the studio shows the weather that is asked for, and goes on showing it. It used to show another where the hour could not have the one asked for, as with heat at ten in the morning, and the weather turned after an hour.
- e84b32c: With reduced motion on, the thought bubble no longer grows as it opens and shrinks as it shuts. It fades, as the panels do.
- e651a4c: The admin commands only ask a Bigfish that is not on this machine when given `--live`. Without it, an address from `--to`, `PIKKU_URL` or a file was asked with the secret in `.dev.vars`, so that secret could be sent somewhere it was never meant for, and a command meant for the Bigfish beside you could reach the deployed one. A secret with a line break in it is also turned away before anything is sent, as what fails to send it could print it.
  
  Running your own: `bun run admin <command> --to https://…` now needs `--live` as well, and reads the secret from `.env.live` or the environment.
- 192aa63: Three fixes to the picture. Bigfish no longer sinks into the ground when waiting or thinking out at a landmark, where it was sat down twice over. Pulled part of the way back, the camera no longer jumps to the other side of the island as Bigfish turns: it goes round. And a device too slow for even the plainest level is left alone, where the picture used to stop to time itself every second and a half.
- 2d273bd: Several things sent at once that all fail the check can no longer go past the day's count of tries. Each was checked before any was written down, so all of them got by. The count is now looked at again, after the check and before anything is written.
- e651a4c: Only leaving a gift and asking under `/api/admin` count against the smaller of the two limits on how often one address may ask, as the docs have always said. Any request that was not a `GET` did, so a `HEAD` or a stray `POST` used up what a visitor had for leaving a gift.

## 1.0.3

### Patch Changes

- fcc2d9a: What is left for Bigfish is now counted by the address it was sent from, as well as by the visitor. A visitor is only a cookie, and one who threw it away was a new visitor with a new day's gift to leave. Three things a day may now be left from one address, whoever leaves them, and nine tries made. A visitor at an address the day's three have been left from is told there is nothing more to leave today.
  
  The address is never written down. A gift is kept with a mark in its place, made from the network and the day and signed with the world's own secret. It is another mark the next day, it cannot be turned back into an address, and it is wiped from the gift when its day is over.
- 8fb2342: The diary says so when another day cannot be reached, and offers the way back to today. It used to go on showing the day it had open, with nothing to say that this was not the day asked for, and stopped keeping up with what was new.
- ccbbcec: A note or a name left for Bigfish can no longer carry hidden characters, and a note can no longer end the quotation it is told to Bigfish in. Characters that take up no room on the page are taken out, and double quotation marks of every kind become plain single ones, so a note such as `Hello" said the keeper` reads `Hello' said the keeper`.
- 1be049a: A picture that says how big it is more than once is turned away at the door. The size that was checked was the last one given, and what draws a picture may go by the first.
- 0aa19f9: The diary no longer shows the same thought twice in a row. When the island refused what Bigfish asked for, the mind often gave the same thought again, word for word, with its next try, and both were shown. They are now read back as one thought, with what Bigfish did about it in the end.
- 96b9c4c: Every answer now tells a browser how to treat it. Nothing the world answers can be shown in a frame or have anything loaded from it, and a page of the site can be framed only by the site itself, so no other site can lay one of Bigfish's pages under something of its own for a visitor to press. Each is also to be taken for the kind of thing it says it is.
- e2d6df0: A picture that is not to be kept is always deleted in the end. If it could not be deleted when Bigfish let its gift go, nothing tried again; now any that are left are deleted whenever a gift is looked at and whenever the world wakes. A gift is also written down before its picture is stored, so no picture can be stored that the world does not know of.
- 8cddd30: One address can no longer ask the world without end. The world is one Durable Object, which gives Bigfish's mind its turns between answers, so a flood from one place could crowd Bigfish out. The Worker now counts before it asks the object anything: 600 requests a minute that only read, and 30 that leave a gift or ask anything under `/api/admin`. One over is answered `429`, with when to ask again.
  
  Running your own: the two counts are new `ratelimits` in `wrangler.jsonc`, which a deploy sets up by itself.
- 28c553a: Sound that could not start tries again at the next click, tap or key. A browser that refused it, or a part of it that did not arrive, used to leave the island silent until the page was loaded again.
- 00cef42: The docs have tabs across the top: World, which goes back to the island, Docs, API and Changelog.
- 71518ea: Two fixes to the admin page. Pressing Lock while a pause or a resume was still being answered no longer opens the page again with no secret behind it. And trying the same secret again, after the island could not be reached, asks the island at once and not ten seconds later.
- b9f820d: The admin page no longer keeps the admin secret in the tab's storage. It is held in the page's memory while the page is open and written down nowhere, so a page that is loaded again asks for it again. A password manager can fill it in.
- 3b2c109: The API has a reference of its own, at `/api`, built from an OpenAPI description of it in `openapi.yaml`. There is a page for each request, with what it takes, what it answers and an example of each. The pages only describe: nothing is sent from them. It takes the place of the page that described the API by hand, whose address now leads to it.
- 83f6719: The site has a changelog, at `/changelog`, with an entry for each release. It is read from the releases on GitHub, so a release's notes are written once.
- 55064b3: Leaving the day's one thing no longer hides where it went. The form gives way to "That is all you can leave today", and what it said of the gift, that it is in the letterbox, used to go with it at once. That now stays above the line.
- 75577d3: The gift form says so when Cloudflare's check that a visitor is a person cannot be loaded, and offers to try again. It used to wait without a word, with a button that could not be pressed.
- 437410d: The towel at the Cove lies flat on the sand. The beach slopes to the sea there, so the towel hung in the air at one end, and Bigfish's legs went through it. The sand under the towel and the parasol is now level.
- f60837c: The watch is kept on a deployed Bigfish. The Worker that a build made did not answer the cron, so the five-minute look was never taken and no word of trouble was ever sent, though nothing said so. A build now makes a Worker that does.
- db9dc2e: A request can no longer start a second, hidden copy of the world inside the one there is, with a mind and a day's budget of its own. The Agents SDK reads a longer address under `/agents/creature-agent/pikku`, or a header it keeps for itself, as the name of a child to start, and both were let through. Now the Worker passes on that one address and nothing else, the Durable Object refuses to start as the child of another, and a world that wakes takes away any copy it finds and says so in its logs.

## 1.0.2

### Patch Changes

- 7704ab0: Bigfish can now tell when a gift is from someone who has left one before. When the name on a gift was on an earlier one, Bigfish is told how many things that name has left, what the last was and how long ago. It goes by the name alone, whatever its capitals, and only Bigfish is told: the line in the diary is the same as ever.
- ff1fd2b: Bigfish now hears of a gift as soon as it has been looked at. The news used to wait for whatever Bigfish had gone on to do, and for the whole of a sleep if bedtime came first, so a gift could seem to get no reaction. Now the mind's turn waits the few seconds a look takes, a Bigfish that is only sitting quietly is told at once, and each gift is heard of on a turn of its own.
- 901fe14: The island no longer goes pale blue when its window changes size, or flashes now and then as it runs. The picture was emptied whenever its size or sharpness changed and stayed empty until the next frame, which was every frame while a window's edge was dragged. It now takes up a new size only as a frame is drawn, and is stretched while the edge is dragged in place of being made again at every size. When the island is built again for a slower device or a new month, the last picture stays up until the new one is ready.
- 9dc5bd3: A visitor may now leave Bigfish one thing a day, where it used to be three. A note or picture that is turned away at the door is not counted as the day's gift, so it can be tried again, three times a day in all. Once the day's gift is left, the gifts page puts the form away and says to come back tomorrow.
- a8a7b94: What Bigfish says out loud now shows over its head, in a bubble with quotation marks round it, under whatever Bigfish is thinking. It used to be seen only in the diary's list of what happened.

## 1.0.1

### Patch Changes

- 3b9e06c: Bigfish eats out of a bowl at the Leafy Patch, where it used to put its nose to the bare ground. The bowl is new: enamel with a blue rim, heaped with berries, and set down where Bigfish eats. It takes the place of the basket beside the fire.
- 8381793: There is a letterbox at the Hollow, and what visitors leave for Bigfish goes into it. A gift used to land somewhere on the island and lie there until Bigfish happened by. Now Bigfish empties the letterbox whenever it is home and awake, which it is after each of its four sleeps, then looks at what was in it one thing at a time.
  
  Anyone watching can see how much is waiting: the letterbox's flag is up, letters show at its mouth, a tag over it gives the number, and the gifts button in the corner carries the same number. Anything that was waiting about the island is in the letterbox now.
- 4041a42: Fixed Bigfish's eyes staying shut, Bigfish sliding along with its legs still, and the animals and fireflies not moving, on a computer that asks for reduced motion. Windows asks for it whenever its animation effects are turned off. What is alive now moves all the same. Only the sway in the wind, the shimmer of heat, the twinkle of the stars and the camera's drift back are held.
- 559cd57: The moon in the clock is drawn bigger, so that it fills the clock's round head and no longer looks lost in it.
- 99fb1b9: Fixed the camera unwinding every turn it had been spun. Left alone after being swung round and round, it now drifts back the shorter way.
- cdff9ce: The night sky has far more stars. They differ in size, brightness and colour, the brightest have four points, and over half of them lie in a river across the sky. They twinkle, come out the brightest first as it gets dark, and thin out under a bright moon.
- a97904a: On a phone, the page now opens with only the island and Bigfish's thoughts showing, and the note for a first visit is not shown there. The button in the bottom corner brings up the rest.
- a715701: A button in the bottom left corner puts away everything laid over the island, for anyone who would sooner just watch, and brings it back. Bigfish's thoughts still show.
- 819e142: Bigfish can be heard eating. With the sound on, there is a soft chewing while Bigfish has its nose in the bowl at the Leafy Patch: a few chews, a breath, and a few more. It is quieter than anything else on the island and fades out as the camera pulls back.
- 92b2e11: The page on who Bigfish is now shows only what Bigfish has added: what it has become, worked out, is curious about, wonders about and has come to think. The persona Bigfish began with is no longer printed there.
- cbee1c4: Fixed the diary, and any other page of the viewer, going blank for up to five minutes after a release. The world now takes up a new version as soon as the site does, and a page that cannot be drawn says so and leaves the island on the screen.

## 1.0.0

### Major Changes

- 2fa970b: The first release.
