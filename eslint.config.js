// @ts-check
import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // skills/imennyk/scripts/: the scripts built from src/ (pnpm build:skill) and the helpers moved
  // from Predok as they are (Chrome over CDP, ImageMagick); those get rewritten in TypeScript at
  // stage 3 of docs/overview.md, until then outside the lint.
  {
    ignores: [
      "node_modules/",
      "dist/",
      "coverage/",
      "skills/imennyk/scripts/",
      // Generated copy of the shared library of Predok (src/shared/README.md): never edited here.
      "src/shared/",
      // Worktrees of parallel sessions: each one lints itself.
      ".claude/worktrees/",
      // Throwaway measurements with their own package.json and tsconfig (docs/changes/l1-segmenter-probe.md).
      "probes/",
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
  prettier,
);
