/** A message for the rider, like ValueError in the Python service. */
export class Refusal extends Error {
  name = "Refusal";
}

/** The phone couldn't open another connection, several times in a row and each
 * time at once. The sensor itself may be fine. */
export class PhoneBusy extends Error {
  name = "PhoneBusyError";
}
