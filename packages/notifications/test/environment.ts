export const testRuntime = {
  // oxlint-disable-next-line krak-stack/no-runtime-globals -- Vitest selects suites before test layers exist.
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL,
};
