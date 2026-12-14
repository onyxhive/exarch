export interface Elapsed {
  readonly elapsed: string;
}

export type TaskBuilder<C extends object, T extends Elapsed> = (chat: C, now: number) => T;

export function stableTasks<C extends object, T extends Elapsed>(build: TaskBuilder<C, T>): TaskBuilder<C, T> {
  const built = new WeakMap<C, T>();
  return (chat, now) => {
    const fresh = build(chat, now);
    const previous = built.get(chat);
    if (previous && previous.elapsed === fresh.elapsed) return previous;
    built.set(chat, fresh);
    return fresh;
  };
}
