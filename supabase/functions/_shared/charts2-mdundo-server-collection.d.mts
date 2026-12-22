export function collectQualifiedMdundo<T extends {bytes: Uint8Array}>(
  fetchOriginal: (attempt: number) => Promise<T>
): Promise<T>;
