export class AssertionFailure extends Error {}

export function ensure(
  condition: unknown,
  errorMessage: string,
): asserts condition {
  if (!condition) throw new AssertionFailure(errorMessage);
}
