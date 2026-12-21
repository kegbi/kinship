/**
 * Runs the jobs in order, at most `limit` at once. After a failure no further
 * job starts, and the running ones finish, so each still removes what it
 * started.
 */
export async function runPool(
  jobs: readonly (() => Promise<void>)[],
  limit: number,
): Promise<void> {
  const errors: unknown[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (errors.length === 0) {
      const job = jobs[next];
      if (!job) return;
      next += 1;
      try {
        await job();
      } catch (error) {
        errors.push(error);
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(
      errors,
      errors.map((error) =>
        error instanceof Error ? error.message : String(error)
      ).join("\n"),
    );
  }
}
