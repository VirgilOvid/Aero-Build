# The space game

Riding pays for a spaceship and flies it to Alpha Centauri. It's off until the rider turns it on: at the first start, or later with the switch **Space game**. In the desktop app that's under Profile and settings › Ride, and on the phone in Settings under Riding.

## The switch

- It's `useSpace` in the profile. Like the switches for Intervals.icu and the AI coach, it belongs to the device and isn't in the account. A backup has it.
- **Off, Aero is as if the game weren't there.** No ride is paid, no page is added, and the look of Aero is the same either way. New code outside `space/` asks `useSpaceOn()` first.
- The first start asks about it after the AI coach. After "Turn it on", "Turn off" is right there.
- `space/Guide.jsx` then explains the game in four pages: the ship, what rides pay, the week, and what's on board. It opens by itself once per rider, not per device: having seen it is an entry in the log book. The first start, a ride and Devices go before it. **How it works** in Stores opens it again, and the amounts on the Ship page open Stores.
- On, Aero has the Ship pages, a counter during a ride, and a screen after it. On the phone, Ship takes the place of Devices, which opens from the pill at the top.
- Nothing is lost by turning it off. The ship and its parts stay, and rides from the time in between are paid when it's on again.

## The rules

| What you do | What it pays |
| --- | --- |
| A minute in zones 1 and 2 | 2 fuel |
| A minute in zone 3 or higher | 3 alloy |
| A planned ride, finished | Crystal, and power for the outposts. All of a week's rides together pay 70, and nine days of power. |
| All planned rides of a week | 150 fuel, 40 alloy and 30 crystal |
| Reaching a stop | Alloy and crystal |

Fuel flies the ship, past eleven stops: the Moon, Mars, the asteroid belt, Jupiter, Saturn, Uranus, Neptune, Pluto, Voyager 1, the Oort cloud and Alpha Centauri. A ride's fuel burns evenly for seven days, so the ship also flies on rest days. Alloy and crystal build parts. When a ship has all six parts, the next ship opens, and its parts can go up to level 5.

The training plan comes first, so the rules follow it:

- **Harder never pays more.** Zone 3 and zone 6 pay the same. A ride pays at most the alloy that its workout has, and more effort than that pays like easy riding. So there's no reason to ride above the workout.
- **More never pays crystal.** Rides beyond the plan give fuel and alloy, and nothing else.
- **Easy weeks and the taper pay the full bonus.** The bonus is for doing what the plan says.
- **Rest costs nothing.** Nothing decays or runs out. Without rides the ship waits.
- **The same workout pays every rider the same.** Zones come from the rider's own FTP.
- Without a plan, three finished workouts are a full week. Finished means 90% of the time.

Two years of simulated plans gave these times: the first part after 5 to 10 days, the first ship after 3 to 6 weeks, and the end of the trip after about a year with 3 to 5 hours a week.

Nobody waits longer than 4 weeks for something new, for 3 years. `tests/space-years.test.mjs` checks it with simulated riders who play by the real rules, also when they skip half of their rides. Somebody with only three rides a week who skips half of them can have a few weeks without any ride, and then it can take 5 or 6. `tests/space-five-years.test.mjs` has the longest wait for the big things: ships, parts, upgrades, stars and outposts. In five years it's 2 weeks with 8 hours or more a week, and 5 or 6 weeks with less. A change may only make these numbers better.

## The voyages

After Alpha Centauri the rider chooses the next star. There are always three to choose from: 8, 12 and 16 weeks away, like a short, a usual and a long plan. The one that fits the rest of the plan is marked.

- **Only planned rides fly there.** All of a week's rides together are one week of the way, as in the atlas. Length and power change nothing, and rides beyond the plan don't help.
- A star pays 25 alloy and 10 crystal for each week of the way, so no length pays better.
- Rides count from Alpha Centauri on, also while no star is chosen. What is left over after an arrival counts for the next star.
- Each engine makes voyages 3% faster, because fuel no longer moves the ship. With the best ones, 8 weeks become 6.6.
- `space/stars.mjs` has the 24 stars. They're real, and their facts follow the rules of the atlas. That's about five years of full weeks. A new star goes at the end of its length.
- The choice is the entry `voyage-<star>`, and the arrival is `stop-<star>`. Two devices without a connection can each choose one, and then the ship flies to both, one after the other.
- `space/art/stars.py` draws them, 96 by 96 pixels each, into `stars.png`.

## The map

The Trip page is a small 3D galaxy in pixels. It has three levels, and the zoom goes smoothly through them: the first trip around the Sun, the stars of the voyages, and the whole galaxy. The way that is flown is red, and every dash of a voyage is a week.

- `space/galaxy.mjs` draws it on a plain canvas, without a library, in 1 pixel for every 2 of the page. The galaxy and its clouds are made from a seed when the page opens for the first time, so nothing is downloaded.
- The stars are where they really are, but the distances are pressed together a little. The first trip isn't to scale, because a true map would be empty.
- The names are ordinary buttons over the canvas, so the keyboard, the controller and a screen reader can use the map. A name that would cover another one isn't shown.
- `space/Trip.jsx` has the page around it: the levels, and a card for the place that is picked. The next star is chosen on the map too.
- Between the stars the camera turns so that those to choose from are far apart.
- Only the flame and a few stars move by themselves, 4 times a second. If the device asks for less movement, nothing does.
- `space/art/map.py` makes the small pictures from the large ones, into `map.png`. `map.json` says where each one is. Run it again when a drawing changes.

## The expeditions

Every month has one: four weeks from its first Monday on, named after a real mission from that month. It has its own patch.

- **The rider's own plan is the goal.** Three of every four planned rides earn the patch, so a missed ride changes nothing, and there's no streak to break. Without a plan it's nine finished workouts.
- Only rides that were paid crystal count. So length and power change nothing, and neither do rides beyond the plan.
- A week of holidays inside a training plan asks for nothing. At least four rides are needed.
- **It pays only the patch.** Nobody should feel that they have to ride because of an event.
- An expedition comes back every year. The patch gets a silver edge in the second year and a golden one in the third.
- One that can't be reached anymore makes way for the next one, so no screen shows a failure. After a fifth Monday, that week waits for the next one too.
- `space/expeditions.mjs` has the twelve missions, and `rules.mjs` the rule. The patch is the entry `expedition-<year>-<month>`. Two weeks after its end a month can't be earned anymore, because a new plan may have replaced the one that it had.
- `space/art/expeditions.py` draws them, 72 by 72 pixels each, into `expeditions.png`: a column for each month and a row for each edge.

## The flight during a ride

The ship flies above the workout, at the time of the ride, and passes a planet every half hour. So a long ride passes more of them.

- **It's only for looking at.** It pays nothing, and it changes nothing about the trip. Power makes the ship no faster.
- Places ahead are dark, and the one that the ship passes is large. There are no words.
- The solar system is open from the start. Stars join in once the ship has been there. Each ride goes on where an hour of the last one ended.
- `space/flight.mjs` has the rule and `space/Flight.jsx` draws it, with the ship as it is: its parts, their levels and its paint.

## The flight report

A year on one picture, to share or to keep: rides, hours, what was built and found, the hours of every week, the patches, and the ship in its paint. It opens from Patches.

- It shows the ship, the place and the counts as they were at the end of that year. In January the year that just ended comes first.
- **No power, heart rate, weight or name is on it**, because it's made for others to see.
- It pays nothing and saves nothing. Everything on it follows from the rides and the log book.
- `space/report.mjs` has the numbers and `space/Report.jsx` the drawing, 1080 by 1350 pixels. Android shares it as a file; the desktop saves or copies it.

## The outposts

There's one at every stop from the Moon to the Oort cloud, ten in all, and they work day and night. Each has two machines that make cargo, and one that helps the rest of the game. Cargo buys machines and their levels, and nothing else. The first drill on the Moon is free.

- **Only planned rides power them.** All of a week's rides together are nine days of power, as in the atlas: length and effort change nothing, an easy week counts the same, and rides beyond the plan give none. Up to 14 days are kept, so four of five planned rides are enough, and so is a holiday of two weeks.
- **Without power they wait.** Nothing breaks, runs out or gets lost.
- Every fifth level of a machine doubles what it makes, up to level 50. The machine that helps has five levels.
- The farther a place, the more its machines make and cost. A new place starts slowly and then overtakes the ones before it.
- Somebody of the crew can work at each place, and it makes twice as much. Everybody has three or four places where they feel at home, and there it's three times as much. So a plan without sprints, and without Kit, loses next to nothing.
- Every building at a star makes all of these outposts 4% better.
- **While away** shows what was made since the last visit, after six hours or more. When that was is `aero:space-seen` in localStorage, for each device.
- A red mark is only for something new: a machine that can be built, or a place without anybody while somebody is free. A place where a level can be bought has a small white arrow.

| Place | Makes cargo | Helps, with each level |
| --- | --- | --- |
| Moon | Drill, Smelter | Workshop: ship parts cost 2% less alloy |
| Mars | Rovers, Brickworks | Greenhouse: the crew helps 10% more |
| Asteroid belt | Harpoon, Crusher | Foundry: the Moon and Mars make 40% more |
| Jupiter | Balloon, Gas works | Fuel scoop: rides fly 3% further, and voyages go 1% faster |
| Saturn | Ice cutter, Ring mill | Laboratory: the belt and Jupiter make 40% more |
| Uranus | Pump, Bottling hall | Batteries: two more days of power are kept |
| Neptune | Kites, Compressor | Wind farm: all outposts make 15% more |
| Pluto | Sled, Kiln | Cold store: machines cost 3% less |
| Voyager 1 | Museum, Gift shop | Relay: 1 crystal in every week with a ride |
| Oort cloud | Comet net, Snowplow | Lighthouse: 8 alloy in every week with a ride |

- `space/works.mjs` has all of it, with the numbers at the top. The cargo isn't saved: it follows from the rides, the machines and the jobs in the log book, each with its time. So two devices agree, also after both bought something without a connection.
- A level is the entry `work-<place>-<machine>-<level>`, and a job is `job-<person>-<time>`. That's about 800 levels in five years.
- Simulated riders buy about 20 levels in the first two weeks after the Moon, 400 in the first year, and 40 in the fifth. A rider with 3 hours a week has nearly the same levels in the end as one with 12. Somebody whose trip was over when the outposts came gets one new place about every week.
- `space/Works.jsx` has the pages. `space/art/works.py` draws the machines, 48 by 64 pixels each, into `works.png`, and the ground of each place into `worklands.png`.

## The outposts at the stars

Alpha Centauri and every star after it can have an outpost with five buildings: a landing pad, homes, a garden, a power plant and an observatory. They're under **Stars** on the Outposts page.

- They cost fuel, alloy and crystal. From Alpha Centauri on, **fuel no longer burns** and is kept for them, because it no longer moves the ship. So easy riding stays useful.
- The first outpost costs 3,900 fuel, 840 alloy and 1,030 crystal in all, and every further one 5% more. Crystal decides how fast it goes, and only planned rides pay that.
- A finished outpost sends 5 crystal in every week with a ride. It comes in the supply crate.
- With 24 stars there are 125 buildings. Riders who do all their rides need more than five years for them.
- `space/outposts.mjs` has the buildings and their prices, and `rules.mjs` the rest. A building is the entry `base-<star>-<building>`.
- `space/art/outposts.py` draws them: four kinds of ground into `grounds.png`, and three styles of the buildings into `outposts.png`. The number of the outpost decides which ones it has, so two in a row never look alike.

## The paint shop

**Paint** on the Ship page opens it. A look has a color, a pattern and flames, and all ships wear it. Tapping a paint shows it on the ship right away, also one that the rider doesn't have yet.

- Paint changes nothing but the look.
- **Some are for sale**, for 100 to 400 alloy and some crystal. Riders who buy all of them before anything else get their second ship up to 4 weeks later. With 3 hours a week the last ship then comes in week 54 instead of 40, because alloy is short. There's still something new at least every 4 weeks.
- **The best ones come from training**: hours, planned rides, full weeks, easy weeks done as planned, a finished training plan, and a ramp test that beats an earlier one. None asks for more than the plan does. They're never lost.
- A training plan is finished after its last day, or with the ride on it, when three of every four rides are done. It has at least four weeks. That's the entry `plan-<last day>`. The rest follows from the log book and the rides, so it also counts what happened before the paint shop.
- `space/paint.mjs` has the paints, what they ask for, and the painter. The app colors the ships' own pictures when it shows them, so a new paint needs one line there and no drawing. Upgraded parts keep their carbon and gold.
- `space/art/flames.py` marks the flames in the pictures, or they'd look like the hull. Run it when a ship's picture changes.
- A bought paint is the entry `paint-<name>`. The look itself is `look` in the profile, because it can change. It's in the account too.

## The parts

| Part | What it does, for each ship that has it |
| --- | --- |
| Engine | Fly 10% further per ride. After Alpha Centauri: voyages go 3% faster. |
| Tanks | 10% more fuel from rides |
| Power | 10% more alloy from rides |
| Habitat | Full weeks pay 15% more |
| Shield | Miss one ride, and keep 25% of the bonus. What is over 100% helps with a second one. |
| Comms | 15 alloy and 5 crystal in every week with a ride |

A part counts from the moment it was built, so it changes nothing about the weeks before.

## The levels

A part starts at level 1. When its ship has all six, each one can go up to level 5. Every level makes it a fifth better, and it looks different: a light trim, carbon, gold, and black and gold.

- A level costs 1.5, 2.5, 3.5 and 6.5 times the alloy of the part, and 15% of that in crystal. Alloy used to pile up, and the crystal keeps extra rides from buying much: an extra hard hour every week buys about 14 more of the 96 upgrades in three years.
- With 3 to 8 hours a week they last three years.
- `space/art/levels.py` draws them from the ships' own pictures, into `levels-<ship>.png`: a column for each part and a row for each level. Run it again when a ship's picture changes, after `flames.py`.

## The atlas

Planned rides also scan the sky. All of a week's rides together are one scan, and a full scan finds a real place: a moon, a comet, a star, a galaxy. There are 156, so they last three years of full weeks. Rides beyond the plan scan nothing.

- `space/finds.mjs` has the 12 sets of 13 finds, each with a name and one fact. A fact is at most 65 characters, true, and not about a record that somebody could break next year.
- `space/atlas.mjs` has the rule. The order is the same for everybody. A new set starts about every 12 finds, so about three are open at a time, and one is complete every three months.
- Nothing of it is in the log book: it follows from the crystal that each ride was paid. So rides from before the atlas count, two devices agree, and no find is ever lost.
- `space/art/finds.py` draws them, 48 by 48 pixels each, into `finds.png`. `finds.json` has their order there.
- **Only add finds at the end of the order.** A new set gets the next `turn`, so nobody's atlas changes.

## The crew

Six people, one for each kind of riding. The first finished ride of their kind brings them aboard, and each one after it helps them to the next rank.

| Who | Whose rides |
| --- | --- |
| Juno, the medic | Recovery, and endurance in an easy week of the plan |
| Ines, the navigator | Endurance, and rides without a workout |
| Otto, the engineer | Sweet spot and tempo |
| Mika, the pilot | Threshold |
| Amara, the botanist | VO₂ max |
| Kit, the scout | Anaerobic and sprint rides, and ramp tests |

- **Every planned ride helps exactly one of them**, an easy one as much as a hard one. Rides beyond the plan help nobody. That's the rule for crystal, so a ride that paid some counts here.
- The ranks come after 1, 5, 12, 25, 45, 75 and 120 rides. Each one has its own suit and its own line of story. Somebody whose rides come every week needs about two years for all of them.
- **They pay nothing**, and at an outpost anybody will do. A plan for long rides has hardly any sprints, and nobody should swap a ride for a reward.
- `space/crew.mjs` has the people and the rule. A ride saves whose it is, as `crew` in its entry. For rides from before the crew, their log tells.
- `space/art/crew.py` draws them, 72 by 72 pixels each, into `crew.png`: a row for each person and a column for each rank. The first column is an outline, for somebody who isn't aboard yet.
- Rides save a place in the list, so a new person goes at the end.

## How it's built

- `space/rules.mjs` has all rules and no screens. `tests/space.test.mjs` tests them.
- `space/on.jsx` has the switch.
- The game is a log book: `ride-<id>`, `week-<Monday>`, `crate-<Monday>`, `stop-<name>`, `voyage-<star>`, `base-<star>-<building>`, `work-<place>-<machine>-<level>`, `job-<person>-<time>`, `paint-<name>`, `plan-<last day>`, `expedition-<year>-<month>`, `part-<ship>-<part>`, and `up2-<ship>-<part>` to `up5-` for its levels. Entries are only added, and what you have is their sum. That's why two devices can both add some without a connection.
- What a ride paid stays, also when the FTP, the plan or the ship changes later.
- `space/useSpace.js` pays every ride that isn't in the book yet, from its recording. That includes rides from other devices, and rides from the two weeks before the game was first turned on.
- The book is the setting `space`. It's in backups, and in the account as items of the kind `space`, so every device has the same ship. An older Aero ignores them.
- The drawings are in `space/art`. `Art.jsx` knows where each one is on the sheet. `space/art/draw.py` draws the newer stops and adds them to it.
- A new stop needs a line in `STOPS`, a drawing, a small one from `space/art/map.py`, a place in `space/galaxy.mjs`, and an outpost in `space/works.mjs`. Riders who are already past it get it with their next visit.

## The look of Aero

It came with the game. Now all of Aero has it, also with the game off. There is no other one.

- `space/look.css` has the phone's and `space/desk.css` the desktop's. They load after `styles.css` and `desk.css`, which have the layout.
- They change colors, type and corners, and hardly any layout. A new screen gets the look by itself if it uses the shared classes.
- `space/colors.js` has the colors that screens set in code. Those of the zones are in `ZONES`, and those of a plan's phases in `PHASES`. `space/look.jsx` has the logo, the icons and the steps of a setup.
- The logo is `public/assets/aero.svg`. `icon.png` and `packaging/icon.icns` are made from it, and Android has its own copies in `res/drawable`.
- Red is the main action and the current page. Blue is what's selected, and blue text can be tapped.
- Inter is for headings and buttons, Public Sans for text, DM Mono for numbers. Jersey 10 is only for the game. Their licenses are in `public/assets/font-licenses.txt`, so every build has them.
