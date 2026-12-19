export type Locale = "en" | "de";

const text = {
  en: {
    busyTitle: "A job is still running",
    busyDetail:
      "Closing now cancels the job and powers the chip down. A half-written chip may need to be written again.",
    cancelJob: "Cancel job and quit",
    keepOpen: "Keep running",
  },
  de: {
    busyTitle: "Ein Auftrag läuft noch",
    busyDetail:
      "Beim Schließen wird der Auftrag abgebrochen und der Chip stromlos geschaltet. Ein halb beschriebener Chip muss eventuell neu geschrieben werden.",
    cancelJob: "Auftrag abbrechen und beenden",
    keepOpen: "Weiterlaufen lassen",
  },
} as const;

export const dialogText = (locale: Locale) => text[locale];
