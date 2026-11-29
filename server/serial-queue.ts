export function createSerialQueue() {
  let tail = Promise.resolve();
  return function serialized<T>(work: () => Promise<T>) {
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };
}
