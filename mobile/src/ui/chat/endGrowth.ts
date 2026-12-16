export interface RowPlaces {
  readonly firstVisibleKey: () => string | null;
  readonly topOf: (key: string) => number | null;
}

interface SteadyRow {
  readonly key: string;
  readonly top: number;
}

export class EndGrowth {
  private height = 0;
  private steady: SteadyRow | null = null;

  resizedTo(height: number, places: RowPlaces): number {
    const growth = height - this.height - this.growthAbove(places);
    this.height = height;
    this.steady = firstVisibleRow(places);
    return growth;
  }

  private growthAbove(places: RowPlaces): number {
    if (!this.steady) return 0;
    const top = places.topOf(this.steady.key);
    return top === null ? 0 : top - this.steady.top;
  }
}

function firstVisibleRow(places: RowPlaces): SteadyRow | null {
  const key = places.firstVisibleKey();
  if (key === null) return null;
  const top = places.topOf(key);
  return top === null ? null : { key, top };
}
