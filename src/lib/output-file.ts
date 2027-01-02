import { File, Paths } from 'expo-file-system';

let lastOutput: { baseName: string; suffix: number } | undefined;

/**
 * Prefer the unsuffixed name. For consecutive copies, resume at the last
 * suffix if it still exists. Earlier gaps may be skipped until the hint
 * resets on a name change, cache cleanup or app restart.
 */
export function uniqueOutputFile(baseName: string): File {
  const hint = lastOutput;
  lastOutput = undefined;
  const first = new File(Paths.cache, `${baseName} (unlocked).pdf`);
  if (!first.exists) return first;

  const numbered = (n: number) => new File(Paths.cache, `${baseName} (unlocked ${n}).pdf`);
  let suffix = 2;
  if (hint?.baseName === baseName && numbered(hint.suffix).exists) {
    suffix = hint.suffix + 1;
  }
  let candidate = numbered(suffix);
  while (candidate.exists) {
    candidate = numbered(++suffix);
  }
  if (suffix > 2) lastOutput = { baseName, suffix };
  return candidate;
}
