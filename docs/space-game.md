# The space game

Training pays for a spaceship and flies it to Alpha Centauri. Rides, runs and swims all count, in Aero or from another app. It's off until the rider turns it on: on Today, which offers it after the first workout, or with the switch **Space game**. In the desktop app that's under Profile and settings › Ride, and on the phone in Settings under Riding.

## The switch

- It's `useSpace` in the profile, and in the account, as the log book is. So the game is on or off for the rider, on every device. A backup has it too.
- Until 0.5.5 each device had its own switch. If the game is on at one of them, it's on at all of them after the update. Off at one says nothing until the rider turns it off there.
- **Off, Aero is as if the game weren't there.** No ride is paid, no page is added, and the look of Aero is the same either way. New code outside `space/` asks `useSpaceOn()` first.
- The setup doesn't ask about it. Today offers it once there is a finished ride, run or swim, and only until the rider answers. The answer is part of the account, so another device doesn't ask again.
- `space/Guide.jsx` then explains the game in four pages: the ship, what rides pay, the week, and what's on board. It opens by itself once per rider, not per device: having seen it is an entry in the log book. The first start, a ride and Devices go before it. **How it works** in Stores opens it again, and the amounts on the Ship page open Stores.
- On, Aero has the Ship pages, a counter during a ride, and a screen after it. A page appears with the first thing on it: Outposts at the Moon, Colonies at Alpha Centauri. A red mark shows that it's new. On the phone, Ship takes the place of Devices, which opens from the pill at the top.
- Nothing is lost by turning it off. The ship and its parts stay, and rides from the time in between are paid when it's on again.

## The rules

| What you do | What it pays |
| --- | --- |
| An hour of riding, running or swimming | 90 fuel, 45 alloy, 15 crystal, and power for the outposts for two and a half days |
| The whole plan of a week | 150 fuel, 40 alloy and 50 crystal |
| Reaching a stop | Alloy and crystal |

Fuel flies the ship, past eleven stops: the Moon, Mars, the asteroid belt, Jupiter, Saturn, Uranus, Neptune, Pluto, Voyager 1, the Oort cloud and Alpha Centauri. A ride's fuel burns evenly for seven days, so the ship also flies on rest days. Alloy and crystal build parts. When a ship has all six parts, the next ship opens, and its parts can go up to level 5. The longer a ship is flown, the more it can be refitted.

Time is what counts:

- **Every ride pays, planned or not.** So does one that was cut short, for its time.
- **More always pays more.** Every hour pays the same, the tenth of a week as much as the first. Nothing has a limit that makes a ride worthless.
- **Harder never pays more.** Power makes no difference to anything, so there's no reason to ride above the workout, and an easy week pays like any other.
- **Easy weeks and the taper pay the full bonus.** The bonus is for doing what the plan says.
- Time on the bike is every second with power, cadence or speed, and the first minute without. So coasting counts, and a bike that stands still doesn't.
- **Another app is as good as Aero.** Rides, runs and swims from Intervals.icu or a file pay for their time, and so do hikes, rowing, cross-country skiing, skating, paddling and the elliptical. Walks, strength and downhill skiing don't: an hour of them trains less. What Strava keeps to itself has no time, so it can't pay.
- **Rest costs nothing.** Nothing decays or runs out. Without rides the ship waits.
- Without a plan, three finished workouts are a full week. Finished means 90% of the time, or 20 minutes for what wasn't planned.
- **Runs and swims of the plan are part of its week**, next to the rides, and a plan can have nothing but runs. They count for the bonus, the patches and the finished plan. One is finished as it is on the calendar: with 80% of its time, or when the rider checks it off.
- A ride keeps what it paid. Until 0.5.3 easy riding paid fuel, harder riding alloy, and only planned rides crystal. `space/rides.mjs` reads both kinds of entries.

Some things take a number of weeks, like a voyage or a find. Their week is **the rider's own**: the hours of the plan, or without one the average of the last four weeks, and at least three hours. So they take everybody about as long, and riding more than usual gets there sooner. A ride saves its seconds as `sec`, and the minutes of that week as `of`, 5% fewer than planned.

Simulated riders who do their whole plan have the first ship after 3 to 5 weeks. With 3 hours a week the trip takes about a year, with 5 hours nine months, and with 12 hours five.

Nobody waits longer than 4 weeks for something new, for 3 years. `tests/long/space-years.test.mjs` checks it with simulated riders who play by the real rules, also when they skip some of their rides or half of them. Somebody with only three rides a week who skips half of them can have a few weeks without any ride, and then it can take 5 or 6. `tests/long/space-five-years.test.mjs` has five years for riders who miss nothing, and the longest wait for the big things: ships, parts, refits, upgrades, stars and colonies. It's 3 weeks at most, in all five years. A change may only make these numbers better.

## The voyages

After Alpha Centauri the rider chooses the next star. There are always three to choose from: 8, 12 and 16 weeks away, like a short, a usual and a long plan. The one that fits the rest of the plan is marked.

- **Every ride flies there.** The hours of the rider's own week are one week of the way, as in the atlas, and more of them get there sooner. Power changes nothing.
- A star pays 25 alloy and 10 crystal for each week of the way, so no length pays better. Farther ones have better ground for the colony.
- Rides count from Alpha Centauri on, also while no star is chosen. What is left over after an arrival counts for the next star.
- Each engine makes voyages 3% faster, because fuel no longer moves the ship. With the best ones, 8 weeks become 6.6.
- `space/stars.mjs` has the 30 stars. They're real, and their facts follow the rules of the atlas. In five years of full weeks, the simulated riders reach 26 to 30 of them. A new star goes at the end of its length.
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
- Every finished ride counts, so one beyond the plan makes up for one that was missed. Length and power change nothing.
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

- **Every ride powers them.** An hour is two and a half days of power, easy or hard, planned or not, so three hours are enough for a week. Up to 14 days are kept, for a holiday of two weeks.
- **More riding always makes more.** What doesn't fit into the store is **overtime**: they make the cargo of those days at once. So an hour is always worth the same.
- **Without power they wait.** Nothing breaks, runs out or gets lost.
- Every fifth level of a machine doubles what it makes, up to level 100. The machine that helps has five levels. **Buy max** takes as many levels as there's cargo for, up to the next doubling.
- The farther a place, the more its machines make and cost. A new place starts slowly and then overtakes the ones before it.
- Somebody of the crew can work at each place, and it makes twice as much. Everybody has three or four places where they feel at home, and there it's three times as much. So a plan without sprints, and without Kit, loses next to nothing.
- Every building at a star makes all of these outposts 4% better.
- **While away** shows what was made since the last visit, after six hours or more. When that was is `aero:space-seen` in localStorage, for each device.
- A red mark is only for something new: a machine that can be built, a choice, a crew find, or a place without anybody while somebody is free. A place where a level can be bought has a small white arrow.

| Place | Makes cargo | Helps, with each level |
| --- | --- | --- |
| Moon | Drill, Smelter | Workshop: ship parts cost 2% less alloy |
| Mars | Rovers, Brickworks | Greenhouse: the crew helps 10% more |
| Asteroid belt | Harpoon, Crusher | Foundry: the Moon and Mars make 40% more |
| Jupiter | Balloon, Gas works | Fuel scoop: rides fly 3% further, and voyages go 1% faster |
| Saturn | Ice cutter, Ring mill | Laboratory: the belt and Jupiter make 40% more |
| Uranus | Pump, Bottling hall | Batteries: rides give 8% more power |
| Neptune | Kites, Compressor | Wind farm: all outposts make 15% more |
| Pluto | Sled, Kiln | Cold store: machines cost 3% less |
| Voyager 1 | Museum, Gift shop | Relay: 1 crystal in every week with a workout |
| Oort cloud | Comet net, Snowplow | Lighthouse: 8 alloy in every week with a workout |

- `space/works.mjs` has all of it, with the numbers at the top. The cargo isn't saved: it follows from the rides, the machines and the jobs in the log book, each with its time. So two devices agree, also after both bought something without a connection.
- A level is the entry `work-<place>-<machine>-<level>`, and a job is `job-<person>-<time>`. Several levels at once are one entry, for the highest of them. With the colonies that's at most 7,700 entries in five years.
- Simulated riders buy 620 to 1,050 levels in the first year, and 65 to 100 in the fifth, when the colonies are what grows. More hours always get further, but a rider with 3 hours a week has more than 80% of the levels of one with 12. Somebody whose trip was over when the outposts came gets one new place about every week.
- `space/Works.jsx` has the pages. `space/art/works.py` draws the machines, 48 by 64 pixels each, into `works.png`, and the ground of each place into `worklands.png`.

## The choices

Some things ask the rider to pick one of two. Both are good, neither can be undone, and nothing ever has to be decided soon.

**Ways.** An outpost asks when its best machine reaches level 10, 20 and 35, and a colony when it becomes a village, a town and a city.

| When | One way | The other way |
| --- | --- | --- |
| First | Night shift: always 50% more | Race crew: double for a day after each workout |
| Second | Cabins: the crew helps twice as much | Convoy: the neighbors make 30% more. From a colony: the outposts back home make 10% more |
| Third | Tool shop: levels cost 30% less | Overdrive: overtime makes double |

- `PATHS` in `space/works.mjs` has them. A choice is the entry `path-<place>-<number>-<way>`. If two devices chose differently, the earlier one counts on both.
- Every star starts without any, so the rider can try the other way at the next one.

**Crew finds.** From the Moon on, every four hours on the bike bring one, like an old satellite: scrap it for alloy, or repair it and all outposts make 2% more for good.

- Only hours count, easy or hard, planned or not. So more riding always brings more of them.
- They wait on the Outposts page, the oldest one first, for as long as it takes.
- `space/salvage.mjs` has the 15 finds and what each way gives. After the last one they start again. A choice is the entry `salvage-<number>-<way>`.
- `space/art/salvage.py` draws them, 64 by 64 pixels each, into `salvage.png`. A new one goes at the end.

## The colonies

Every star is a new start, with a colony that begins from nothing. It has five buildings and cargo of its own, and grows from a camp to a village, a town, a city, a metropolis, a capital, a hub, a star port and a wonder.

| Building | What it does |
| --- | --- |
| Landing pad | Makes cargo. The first level is free. |
| Homes, Garden | Make more cargo |
| Power plant | The colony makes 20% more with each level |
| Observatory | Sends crystal in every week with a workout: 5, and 2 more with each level |

- **Nothing that was earned is taken away.** The ship, the outposts and all colonies stay, and all of them keep working. Only the new place starts small.
- **Each one grows faster.** The crew learns from every level at home and at earlier colonies. That's the experience on the page. A rider with 8 hours a week has the first city after about 3 weeks, and most later ones after 1 or 2.
- **Farther stars have better ground**: 25% more cargo after 12 weeks of travel, and 50% more after 16.
- The first level of a building costs fuel, alloy and crystal, 5% more at every further star. From Alpha Centauri on, **fuel no longer burns** and is kept for this. All other levels cost the colony's own cargo.
- Every size pays alloy and crystal once, by the weeks of the way. So many short trips pay no better than a few long ones.
- Each building at a star still makes all outposts at home 4% better.
- `space/outposts.mjs` has the buildings and the sizes, and `space/works.mjs` lets them work. A building is the entry `base-<star>-<building>`, a level `grow-<star>-<building>-<level>`, and a size `size-<star>-<number>`. Buildings from before the colonies are still there.
- `space/Colonies.jsx` has the page. `space/art/outposts.py` draws the ground of each world into `grounds.png`, and three styles of the buildings into `outposts.png`. The number of the colony decides which style it has, so two in a row never look alike. `space/art/skyline.py` draws the town behind them, which grows with each size, into `skyline.png`.

**Worlds.** Every star has its own kind of world, and something is better there. The card of a star shows it before the rider chooses.

| World | What is better |
| --- | --- |
| Ocean | Homes make three times as much |
| Forest | The garden makes three times as much |
| Desert | The landing pad makes ten times as much |
| Lava | The power plant helps twice as much |
| Ice | Levels cost 30% less |
| Crystal | The observatory sends three times as much |

- Alpha Centauri has a rocky one, where everything is as usual.
- `WORLDS` and `KINDS` in `space/outposts.mjs` have them. The stars are real, and their worlds are made up. Two stars in a row of the same length are never of the same kind.
- They follow from the star and aren't in the log book, so a colony from before has its world too.

## The projects

Large things that take weeks, like a telescope on the Moon. The rider chooses one, and every workout builds a part of it. The picture shows how far it is.

| Project | Where | What each level does |
| --- | --- | --- |
| Telescope | Moon | Outposts +0.5% for every find in the atlas |
| Space elevator | Mars | Every hour of training brings 2 hours of cargo |
| Shipyard | Asteroid belt | Outposts +0.5% for every ship level, also those of gear |
| Reactor | Jupiter | Outposts +50% |
| Ring station | Saturn | Training pays 5% more |
| Drone hangar | Uranus | Crew finds come 10% faster |
| Star gate | First colony | Colonies +25% |
| Star market | Second colony | Colonies +5% for every city |

- **One at a time**, so the choice matters. Nothing can be missed: the others wait.
- **Only time counts**, by the rider's own week, as for a voyage. A level takes 1, 3, 4, 5 and 5 weeks, and training more gets it done sooner. Rides, runs and swims count by their time, and power changes nothing.
- Of the training before the choice, at most half a week counts. So a workout that finishes one isn't lost on the next, and nobody has to choose on the same day.
- The first two levels cost cargo, the next two crystal, and the fifth crystal and alloy. Then the drawing is complete. Five golden levels follow, four weeks each and more expensive every time.
- **Fuel has a use again.** From Alpha Centauri on, 2,000 of it make a level a week shorter, and 2,000 more each further time. The last week is always ridden.
- They connect what stood alone: finds, ship levels and cities now make the outposts or the colonies better. Patches, crew ranks and expeditions still pay nothing.
- `space/projects.mjs` has them, and `space/Projects.jsx` the page. A choice is the entry `project-<name>-<level>`, the end of it `built-<name>-<level>`, and fuel `burn-<name>-<level>-<number>`. If two devices each chose one without a connection, one is built after the other.
- `space/art/projects.py` draws them, 180 by 100 pixels each, into `projects.png`: a column for each one and a row for each level. A new project goes at the end.

## The paint shop

**Paint** on the Ship page opens it. A look has a color, a pattern and flames, and all ships wear it. Tapping a paint shows it on the ship right away, also one that the rider doesn't have yet.

- Paint changes nothing but the look.
- **Some are for sale**, for 100 to 400 alloy and some crystal. Riders who buy all of them before anything else get their second ship a few weeks later.
- **The best ones come from training**: hours, finished workouts, full weeks, easy weeks done as planned, a finished training plan, and a ramp test that beats an earlier one. None asks for more than the plan does. They're never lost.
- A training plan is finished after its last day, or with the ride on it, when three of every four rides are done. It has at least four weeks. That's the entry `plan-<last day>`. The rest follows from the log book and the rides, so it also counts what happened before the paint shop.
- `space/paint.mjs` has the paints, what they ask for, and the painter. The app colors the ships' own pictures when it shows them, so a new paint needs one line there and no drawing. Upgraded parts keep their carbon and gold.
- `space/art/flames.py` marks the flames in the pictures, or they'd look like the hull. Run it when a ship's picture changes.
- A bought paint is the entry `paint-<name>`. The look itself is `look` in the profile, because it can change. It's in the account too.

## The parts

| Part | What it does, for each ship that has it |
| --- | --- |
| Engine | Fly 10% further per workout. After Alpha Centauri: voyages go 3% faster. |
| Tanks | 10% more fuel from training |
| Power | 10% more alloy from training |
| Habitat | Full weeks pay 15% more |
| Shield | Miss one workout, and keep 25% of the bonus. What is over 100% helps with a second one. |
| Comms | 15 alloy and 5 crystal in every week with a workout |

A part counts from the moment it was built, so it changes nothing about the weeks before.

## The levels

A part starts at level 1. When its ship has all six, each one can go up to level 5. Every level makes it a fifth better, and it looks different: a light trim, carbon, gold, and black and gold.

- A level costs 1.5, 2.5, 3.5 and 6.5 times the alloy of the part, and 15% of that in crystal. Alloy used to pile up, and the crystal keeps extra rides from buying much: an extra hard hour every week buys about 14 more of the 96 upgrades in three years.
- With 3 to 8 hours a week they last three years. The refits go on after that.
- `space/art/levels.py` draws them from the ships' own pictures, into `levels-<ship>.png`: a column for each part and a row for each level. Run it again when a ship's picture changes, after `flames.py`.

## The refits

The ships used to be four times the same: the same six parts with the same effects, and only the first year had many upgrades. Now each ship is good at something else, and changes along its paths. So **which ship flies decides what a ride is good for.** The button **Fly** on the Ship page changes it. Without a choice it's the newest ship with all six parts.

| Ship | Its job on every workout | Path | What Mk II, III and IV bring |
| --- | --- | --- | --- |
| Spaceplane | Flies 20% further | Racer | Afterburner, Slingshot, Warp drive |
| | | Explorer | Probes, Drones, Laboratory |
| Heavy rocket | Projects go 20% faster | Builder | Cranes, Welders, Prefab parts* |
| | | Launcher | Satellites, Relays*, Mirrors* |
| Cargo hauler | Every hour brings an hour of cargo | Tanker | Bunkers, Generators, Refinery* |
| | | Trader | Containers, Auction, Trade route |
| Ring ship | Pays up to 20% more as the week fills | Garden | Greenhouses, Seed bank*, Cradle* |
| | | City | Plaza, Theater*, Academy* |

What has a * also helps while another ship flies.

- **A ship can be refitted after 3, 8, 16, 28, 44 and 62 weeks on it**, in all six times. They're weeks of the rider's own, as for a voyage. Each time the rider takes the next step of either path: further on one, or the first of the other. In the end a ship can have all six, so no choice is wrong.
- **Each step is another shape**, and brings gear that no other ship has. The gear goes up to level 10.
- A refit costs 150 alloy and 50 crystal for the first ship, up to 2,600 and 700 for the sixth. The other ships cost 1.2, 1.4 and 1.6 times as much. A level of gear costs mostly alloy, and more every time.
- **It's all by time.** No gear asks for power, and a longer ride always brings more. No ship makes a ride worth less than before.
- In the simulation, a rider with 8 hours a week used to make 90 upgrades in the first year, 29 in the second, one in the third and none after it. Now there are upgrades in all five years, about 40 in each of the last ones.
- What a ship did on a ride is in the ride's entry: `ship` is its number, and `plus_way`, `plus_build`, `plus_cargo` and so on are what it added. So a later choice changes nothing about it.
- The entries are `fly-<time>` for the ship that flies from then on, `refit-<ship>-<path>-<step>`, `gear-<name>-<level>`, and `hull-<time>` for an older shape that the rider wants to see.
- `space/refits.mjs` has the ships' jobs, the paths and the prices. `space/Refits.jsx` draws the paths on the Ship page.
- `space/art/forms.py` draws the 24 shapes, 206 by 252 pixels each, into `forms-<ship>.png`: a column for each step and three rows. The first two are the ship with its two flames, and the third says which part each pixel belongs to. `space/art/solid.py` is the small 3D renderer that it uses. `space/shape.mjs` colors the upgraded parts in the app, as `levels.py` does for the first shapes.

## The atlas

Rides also scan the sky. The hours of the rider's own week are one scan, and a full scan finds a real place: a moon, a comet, a star, a galaxy. There are 156, so they last three years of full weeks. Riding more finds them sooner.

- `space/finds.mjs` has the 12 sets of 13 finds, each with a name and one fact. A fact is at most 65 characters, true, and not about a record that somebody could break next year.
- `space/atlas.mjs` has the rule. The order is the same for everybody. A new set starts about every 12 finds, so about three are open at a time, and one is complete every three months.
- Nothing of it is in the log book: it follows from the rides that are. So rides from before the atlas count, two devices agree, and no find is ever lost.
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

- **Every finished ride helps exactly one of them**, an easy one as much as a hard one, planned or not.
- The ranks come after 1, 5, 12, 25, 45, 75 and 120 rides. Each one has its own suit and its own line of story. Somebody whose rides come every week needs about two years for all of them.
- **They pay nothing**, and at an outpost or a colony anybody will do. A plan for long rides has hardly any sprints, and nobody should swap a ride for a reward.
- `space/crew.mjs` has the people and the rule. A ride saves whose it is, as `crew` in its entry. For rides from before the crew, their log tells.
- `space/art/crew.py` draws them, 72 by 72 pixels each, into `crew.png`: a row for each person and a column for each rank. The first column is an outline, for somebody who isn't aboard yet.
- Rides save a place in the list, so a new person goes at the end.

## How it's built

- `space/rules.mjs` has all rules and no screens. `tests/space.test.mjs` tests them.
- `space/on.jsx` has the switch.
- The game is a log book: `ride-<id>`, `week-<Monday>`, `crate-<Monday>`, `stop-<name>`, `voyage-<star>`, `base-<star>-<building>`, `grow-<star>-<building>-<level>`, `size-<star>-<number>`, `work-<place>-<machine>-<level>`, `path-<place>-<number>-<way>`, `salvage-<number>-<way>`, `project-<name>-<level>`, `built-<name>-<level>`, `burn-<name>-<level>-<number>`, `job-<person>-<time>`, `paint-<name>`, `plan-<last day>`, `expedition-<year>-<month>`, `part-<ship>-<part>`, `up2-<ship>-<part>` to `up5-` for its levels, `fly-<time>`, `refit-<ship>-<path>-<step>`, `gear-<name>-<level>`, and `hull-<time>`. Entries are only added, and what you have is their sum. That's why two devices can both add some without a connection.
- What a ride paid stays, also when the FTP, the plan or the ship changes later.
- `space/useSpace.js` pays every ride that isn't in the book yet, from its recording. That includes rides from other devices, and rides from the two weeks before the game was first turned on.
- `space/others.mjs` has what counts besides the rides in Aero. Such an entry has the place of its sport in a list as `sport`, and its id is `ride-icu-<id>`, or `ride-hand-<session>` for what the rider checked off. The training load only decides who of the crew it helps.
- **Nothing pays twice.** A workout that shares more than half of its time with one in the book is the same one, whichever came first: Aero and a watch can both record a ride, and two apps can have the same run. With an account, what other apps have waits until the book of the other devices is here.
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
