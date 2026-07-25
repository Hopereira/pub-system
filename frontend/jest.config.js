const nextJest = require('next/jest');

const createJestConfig = nextJest({
  dir: './',
});

const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testEnvironment: 'jest-environment-jsdom',
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  transform: {
    '^.+\\.(js|jsx|ts|tsx)$': '<rootDir>/babel-jest-transformer.js',
  },
  testPathIgnorePatterns: [
    '[/\\\\]node_modules[/\\\\]',
    '[/\\\\]\\.next[/\\\\]',
    '[/\\\\]e2e[/\\\\]',
    '[/\\\\]playwright-report[/\\\\]',
    '[/\\\\]test-results[/\\\\]',
  ],
  collectCoverageFrom: [
    'src/**/*.{js,jsx,ts,tsx}',
    '!src/**/*.d.ts',
    '!src/**/index.ts',
  ],
};

module.exports = customJestConfig;
