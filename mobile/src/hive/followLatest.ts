export class FollowLatest {
  private readonly nearLatestPx: number;
  private isFollowing = true;
  private isUserScrolling = false;
  private isMovingAway = false;

  constructor(nearLatestPx: number) {
    this.nearLatestPx = nearLatestPx;
  }

  isFollowingLatest(): boolean {
    return this.isFollowing;
  }

  userScrollStarted(): void {
    this.isMovingAway = false;
    this.isUserScrolling = true;
  }

  userScrollEnded(): void {
    this.isUserScrolling = false;
  }

  scrolled(distanceFromLatest: number): void {
    if (distanceFromLatest <= this.nearLatestPx) {
      if (!this.isMovingAway) this.isFollowing = true;
      return;
    }
    this.isMovingAway = false;
    if (this.isUserScrolling) this.isFollowing = false;
  }

  jumpedToLatest(): void {
    this.isFollowing = true;
    this.isUserScrolling = false;
    this.isMovingAway = false;
  }

  jumpedAway(): void {
    this.isFollowing = false;
    this.isMovingAway = true;
  }
}
