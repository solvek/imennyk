# Завдання

## 1. Модель

- [x] 1.1 `skills/imennyk/assets/blla.onnx` і `blla.onnx.md` (походження, як отримано, sha256)
- [x] 1.2 `markup`: модель скіла після `--model` і `$IMENNYK_BLLA_MODEL` (`command.ts`, `cli.ts`); тест у процесі
- [x] 1.3 Тест: файл збігається з описом і відкривається в onnxruntime
- [x] 1.4 Тест скіла: `markup.mjs run` без `--model` знаходить модель скіла; `pnpm build:skill`

## 2. Документи

- [x] 2.1 `docs/markup.md`, `docs/skill.md`, `SKILL.md`, `NOTICE`

## 3. Перевірка

- [x] 3.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
