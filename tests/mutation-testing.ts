// Stryker runs the tests against instrumented copies of the source, so a test
// that reads a source file as text cannot pass there.
export const underMutationTesting = Boolean(process.env.STRYKER_MUTATOR_WORKER);
