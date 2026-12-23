import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // The Android / iOS app shell is its own package with its own tooling.
    "mobile/**",
    // Browser tests run by Playwright against a built container; installed on their own (docs/BROWSER-TESTS.md).
    "e2e/**",
    // The presentation and simulation sources are plain browser scripts and slide files, built into lib/showcase-pages.generated.ts (docs/SHOWCASE.md).
    "showcase/**",
    "lib/showcase-pages.generated.ts",
  ]),
]);

export default eslintConfig;
