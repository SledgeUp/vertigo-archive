/** Draft package version; trade ABI and signing encodings are not frozen. */
export const INTERFACE_VERSION = '0.0.0-draft' as const;
export const SEPOLIA_CHAIN_ID = 11155111 as const;
export const WAD = 10n ** 18n;
export const COLLATERAL_DECIMALS = 6 as const;

export const EventState = { Open: 0, Closed: 1, Resolved: 2 } as const;
export type EventState = (typeof EventState)[keyof typeof EventState];
export const EventOutcome = { No: 0, Yes: 1, Void: 2 } as const;
export type EventOutcome = (typeof EventOutcome)[keyof typeof EventOutcome];

/** Outcome has meaning only for a resolved event. */
export type ResolutionState =
  | { state: typeof EventState.Open | typeof EventState.Closed }
  | { state: typeof EventState.Resolved; outcome: EventOutcome };
