export const DebounceError = new Error('DebounceError');

const pending: Record<string, () => void> = {};

/** Only the last call for a given key wins: earlier pending calls reject with DebounceError. */
export function debouncePromise<T>(key: string, fn: (resolve: (v: T) => void, reject: (e: any) => void) => void, delay = 0): Promise<T> {
  if (pending[key]) pending[key]();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      delete pending[key];
      fn(resolve, reject);
    }, delay);
    pending[key] = () => {
      clearTimeout(timer);
      reject(DebounceError);
    };
  });
}
