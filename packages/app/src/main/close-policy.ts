export type CloseDecision = "close" | "ask" | "cancel-and-close" | "stay";

/**
 * What to do when the user closes the window. While a job runs the chip may be powered, so the user is
 * asked first; confirming cancels the job (which powers the chip down) before the app quits.
 * A live diagnostics session only reads: it is ended without asking.
 */
export function closeDecision(state: {
  busy: boolean;
  live?: boolean;
  confirmed?: boolean;
}): CloseDecision {
  if (!state.busy) return state.live ? "cancel-and-close" : "close";
  if (state.confirmed === undefined) return "ask";
  return state.confirmed ? "cancel-and-close" : "stay";
}
