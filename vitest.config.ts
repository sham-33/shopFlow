import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases in tsconfig.json, including the ones that
  // `nest g library` adds (for example `@app/common`).
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    passWithNoTests: true,
    // `npm run test:cov` fails when unit coverage drops below the team bar
    // (docs/engineering-conventions.md, Testing).
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['apps/*/src/**/*.ts', 'libs/*/src/**/*.ts'],
      exclude: [
        // Wiring and declarations, as in the team's jest-unit.json.
        '**/main.ts',
        // Entry point of each service's migration Job; runMigrationJob is tested.
        '**/src/migrate.ts',
        '**/index.ts',
        '**/*.module.ts',
        '**/*.entity.ts',
        '**/*.dto.ts',
        '**/*.query.ts',
        '**/constants.ts',
        '**/constants/**',
        '**/migrations/**',
        // Entry point of the TypeORM CLI only.
        '**/config/data-source.ts',
        // Database adapters: tested against real Postgres by the integration
        // tests (*.int-spec.ts), not by mocked unit tests.
        '**/typeorm-*.repository.ts',
      ],
      thresholds: {
        lines: 80,
        statements: 80,
        branches: 70,
        functions: 75,
        // The support agent's safety depends on these (docs/support-agent-plan.md, section 11).
        'apps/support-agent-service/src/{harness,hooks,tools}/**/*.ts': { lines: 85 },
      },
    },
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['{apps,libs}/**/*.spec.ts'] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['{apps,libs}/**/*.int-spec.ts'],
          // Starting Postgres, Kafka and a whole service takes seconds, more
          // when Docker first pulls an image; events then cross Kafka.
          hookTimeout: 120_000,
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'e2e',
          include: ['e2e/**/*.e2e-spec.ts'],
          // Each suite starts the built services as processes, and some
          // scenarios stop one and start it again. `npm run test:e2e` runs the
          // suites one after the other: each needs three Postgres and a Kafka.
          hookTimeout: 180_000,
          testTimeout: 120_000,
        },
      },
    ],
  },
});
