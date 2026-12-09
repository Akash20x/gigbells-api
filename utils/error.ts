/**
 * Safely gets a human-readable message from an unknown caught value.
 */
export const getErrorMessage = (
  error: unknown,
  fallback = "Unexpected server error",
): string =>
  error instanceof Error && error.message ? error.message : fallback;
