import { runPool } from "./pool.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("the pool runs at most its limit at once and finishes every job", async () => {
  let running = 0;
  let peak = 0;
  const done: number[] = [];
  await runPool(
    Array.from({ length: 7 }, (_, index) => async () => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, 5));
      running -= 1;
      done.push(index);
    }),
    3,
  );
  assert(peak === 3, `the pool ran ${peak} jobs at once`);
  assert(done.length === 7, "a job never ran");
});

Deno.test("a failed job stops new ones, and the running ones still clean up", async () => {
  const events: string[] = [];
  let failure: unknown;
  try {
    await runPool([
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        events.push("cleaned up");
      },
      () => Promise.reject(new Error("suite failed")),
      () => {
        events.push("started late");
        return Promise.resolve();
      },
    ], 2);
  } catch (error) {
    failure = error;
  }
  assert(
    failure instanceof Error && failure.message === "suite failed",
    "the failure is reported as it was thrown",
  );
  assert(
    events.join() === "cleaned up",
    `a job started after a failure, or one was abandoned: ${events}`,
  );
});

Deno.test("several failures are reported together", async () => {
  let failure: unknown;
  try {
    await runPool([
      () => Promise.reject(new Error("first")),
      () => Promise.reject(new Error("second")),
    ], 2);
  } catch (error) {
    failure = error;
  }
  assert(
    failure instanceof AggregateError && failure.errors.length === 2,
    "a second failure is lost",
  );
});
