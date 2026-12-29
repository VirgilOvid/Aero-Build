// What the log book says about a ride. Until 0.5.3 an entry had no time on the bike: then
// only the planned rides of a week paid crystal, 70 for all of them together.
const WEEK = 70;

/** Whether it was finished. Those rides fill the week, earn patches and help the crew. */
export const finished = (ride) => (ride.sec === undefined ? ride.crystal > 0 : ride.done === true);
export const hoursOf = (ride) => (ride.sec === undefined ? ride.fuel / 120 + ride.alloy / 180 : ride.sec / 3600);
/** The part of the rider's own week that it was. More than the week has adds up too. */
export const share = (ride) => (ride.of ? ride.sec / 60 / ride.of : ride.crystal ? 1 / Math.round(WEEK / ride.crystal) : 0);
