import { useCallback, useState } from "react";
import { readCached, writeCached } from "./deviceCache";
import { isPlace, placeToOpen, type Place } from "./lastPlace";
import { useSavedHives } from "./savedHives";

const LAST_PLACE_KEY = "last-place";

export function usePlace() {
  const hives = useSavedHives();
  const [last, setLast] = useState(() => readCached(LAST_PLACE_KEY, isPlace));

  const openPlace = useCallback((place: Place) => {
    setLast(place);
    writeCached(LAST_PLACE_KEY, JSON.stringify(place));
  }, []);

  return { place: placeToOpen(last, hives), openPlace };
}
