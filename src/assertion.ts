export class AssertionFailure extends Error {}

export function assert(
  condition: unknown,
  errorMessage: string,
): asserts condition {
  if (!condition) throw new AssertionFailure(errorMessage);
}

export { assert as ensure };
