const CHECK_EVERY_MS = 60 * 60_000;

export function isUpdateCheckDue(lastCheckedAt: number, now: number): boolean {
  return now - lastCheckedAt >= CHECK_EVERY_MS || now < lastCheckedAt;
}
