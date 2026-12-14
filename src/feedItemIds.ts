interface Identified {
  readonly id: string;
}

let createdItemCount = 0;

export function newItemId(): string {
  createdItemCount += 1;
  return `feed-item-${createdItemCount}`;
}

export function lineItemId(lineId: string): string {
  return `line-${lineId}`;
}

export function itemIdFor(items: readonly Identified[], lineId: string | undefined): string {
  if (lineId === undefined) return newItemId();
  const id = lineItemId(lineId);
  return items.some((item) => item.id === id) ? newItemId() : id;
}
