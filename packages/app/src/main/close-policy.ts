export type CloseDecision = "close" | "ask" | "cancel-and-close" | "stay";

/**
 * What to do when the user closes the window. While a job runs the chip may be
 * powered, so the user is asked first; confirming cancels the job (which powers
 * the chip down) before the app quits.
 */
export function closeDecision(state: { busy: boolean; confirmed?: boolean }): CloseDecision {
  if (!state.busy) return "close";
  if (state.confirmed === undefined) return "ask";
  return state.confirmed ? "cancel-and-close" : "stay";
}
