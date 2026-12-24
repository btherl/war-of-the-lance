// Slow tests (the comparisons with the original game, whole games, long fuzz runs) run only
// in the full suite: `npm run test:all`, or when the file is named on the command line
// (vitest.config.ts sets ALL_TESTS then). `npm test` leaves them out.

/** Whether this run leaves the slow tests out. */
export const quickRun = !process.env.ALL_TESTS;
