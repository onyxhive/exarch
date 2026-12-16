export interface Frame {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface MenuSpace {
  readonly width: number;
  readonly height: number;
  readonly keyboardHeight: number;
  readonly menuHeight: number;
}

export interface MenuPlacement {
  readonly left?: number;
  readonly right?: number;
  readonly top?: number;
  readonly bottom?: number;
  readonly maxWidth: number;
  readonly maxHeight: number;
  readonly isRightAligned: boolean;
  readonly isBelow: boolean;
}

export const MENU_MIN_WIDTH = 208;
export const MENU_ITEM_HEIGHT = 48;
export const MENU_HEADER_HEIGHT = 36;
export const MENU_PADDING = 6;
const MENU_MAX_WIDTH = 290;
const ANCHOR_GAP = 8;
const EDGE_GAP = 10;
const BOTTOM_GAP = 20;
const TOP_GAP = 50;

function edgeOffset(wanted: number, spaceWidth: number): number {
  return Math.max(EDGE_GAP, Math.min(wanted, spaceWidth - MENU_MIN_WIDTH - EDGE_GAP));
}

export function menuHeightOf({ itemCount, hasHeader }: { itemCount: number; hasHeader: boolean }): number {
  return itemCount * MENU_ITEM_HEIGHT + (hasHeader ? MENU_HEADER_HEIGHT : 0) + MENU_PADDING * 2;
}

export function placeMenu(anchor: Frame, space: MenuSpace): MenuPlacement {
  const isRightAligned = anchor.x + anchor.width / 2 >= space.width / 2;
  const side = edgeOffset(isRightAligned ? space.width - anchor.x - anchor.width : anchor.x, space.width);
  const floor = space.height - space.keyboardHeight - BOTTOM_GAP;
  const below = anchor.y + anchor.height + ANCHOR_GAP;
  const roomBelow = floor - below;
  const roomAbove = anchor.y - ANCHOR_GAP - TOP_GAP;
  const coversAnchor = space.menuHeight > Math.max(roomBelow, roomAbove) && space.menuHeight <= floor - TOP_GAP;
  const isBelow = coversAnchor || space.menuHeight <= roomBelow || roomBelow >= roomAbove;
  const top = coversAnchor ? floor - space.menuHeight : below;

  return {
    ...(isRightAligned ? { right: side } : { left: side }),
    ...(isBelow ? { top } : { bottom: space.height - anchor.y + ANCHOR_GAP }),
    maxWidth: Math.min(MENU_MAX_WIDTH, space.width - side - EDGE_GAP),
    maxHeight: Math.max(0, isBelow ? floor - top : roomAbove),
    isRightAligned,
    isBelow,
  };
}
