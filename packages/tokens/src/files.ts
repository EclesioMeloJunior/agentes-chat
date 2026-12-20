/** One uploaded version, whether sent by a person or an agent's computer. */
export const DRIVE_FILE_BYTES = 256 * 1024 * 1024;

/** Public Drive links last one day from creation or renewal unless a different duration was requested. */
export const DRIVE_LINK_DEFAULT_MINUTES = 24 * 60;
/** Only this explicit choice removes the time limit. Missing, zero or invalid minutes never do. */
export type DriveLinkMinutes = number | "never";
