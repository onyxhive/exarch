export interface DraftStorage {
  readonly read: (key: string) => string | null;
  readonly write: (key: string, text: string) => void;
  readonly forget: (key: string) => void;
}

export class DraftShelf {
  private readonly storage: DraftStorage;
  private readonly drafts = new Map<string, string>();

  constructor(storage: DraftStorage) {
    this.storage = storage;
  }

  draftFor(key: string): string {
    return this.drafts.get(key) ?? this.storage.read(key) ?? "";
  }

  keep(key: string, text: string): void {
    this.drafts.set(key, text);
  }

  save(key: string): void {
    const text = this.drafts.get(key);
    if (text === undefined) return;
    if (text === "") this.storage.forget(key);
    else this.storage.write(key, text);
  }
}
