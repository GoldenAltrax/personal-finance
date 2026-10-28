/** Runs once when a server starts: kick off the background jobs (Node runtime only). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NODE_ENV === "production" && !process.env.TZ) {
    console.warn(
      `[config] TZ isn't set, so "today" follows the server's zone (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Set TZ in .env, e.g. TZ=Asia/Kolkata.`,
    );
  }
  const { startScheduler } = await import("./lib/jobs/scheduler");
  startScheduler();
}
