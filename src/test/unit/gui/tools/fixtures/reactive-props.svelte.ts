/**
 * $state-backed props for `mount()` fixtures — mutating the returned object
 * from a spec drives real prop updates into the mounted component
 */
export function reactiveProps<T extends Record<string, any>>(initial: T): T {
  const props: T = $state(initial);
  return props;
}
