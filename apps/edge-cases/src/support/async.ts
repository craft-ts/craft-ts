import { vi } from 'vitest';
import { CraftTestBed } from '@craft-ts/core/testing';

export type Deferred<T> = {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
};

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Exécute `run` dans un contexte CraftTS de test, horloge virtuelle activée. */
export async function inCraft<T>(run: () => T | Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try {
    return await CraftTestBed.runInCraftContext(run);
  } finally {
    vi.useRealTimers();
  }
}

export const settle = () => vi.runAllTimersAsync();
