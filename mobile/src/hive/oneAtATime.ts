export class OneAtATime {
  private readonly work: () => Promise<void>;
  private isRunning = false;
  private isWantedAgain = false;

  constructor(work: () => Promise<void>) {
    this.work = work;
  }

  async run(): Promise<void> {
    if (this.isRunning) {
      this.isWantedAgain = true;
      return;
    }
    this.isRunning = true;
    do {
      this.isWantedAgain = false;
      await this.work().catch(() => undefined);
    } while (this.isWantedAgain);
    this.isRunning = false;
  }
}
