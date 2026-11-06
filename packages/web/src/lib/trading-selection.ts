export type SlipLeg = { eventId: number; yes: boolean };
/** Sheet actions are idempotent; selecting a side twice must not remove it. */
export function addMarketLeg(legs: SlipLeg[], eventId: number, yes: boolean) {
  if (!Number.isInteger(eventId) || eventId < 0 || eventId > 7)
    throw Error("Invalid event.");
  if (!legs.some((l) => l.eventId === eventId) && legs.length >= 3)
    throw Error("A slip can include up to three events.");
  return [...legs.filter((l) => l.eventId !== eventId), { eventId, yes }].sort(
    (a, b) => a.eventId - b.eventId,
  );
}
