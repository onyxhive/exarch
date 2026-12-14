export class FollowLatest {
  private readonly nearLatestPx: number;
  private isFollowing = true;
  private isUserScrolling = false;

  constructor(nearLatestPx: number) {
    this.nearLatestPx = nearLatestPx;
  }

  isFollowingLatest(): boolean {
    return this.isFollowing;
  }

  userScrollStarted(): void {
    this.isUserScrolling = true;
  }

  userScrollEnded(): void {
    this.isUserScrolling = false;
  }

  scrolled(distanceFromLatest: number): void {
    if (distanceFromLatest <= this.nearLatestPx) {
      this.isFollowing = true;
      return;
    }
    if (this.isUserScrolling) this.isFollowing = false;
  }

  jumpedToLatest(): void {
    this.isFollowing = true;
    this.isUserScrolling = false;
  }
}
