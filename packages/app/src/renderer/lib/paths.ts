/** The last part of a path, whichever separator the system uses. */
export const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;
