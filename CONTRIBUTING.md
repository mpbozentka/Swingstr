# Contributing to Swingstr

Thanks for your interest in Swingstr. Bug reports, ideas from coaches, and code changes are all welcome.

## Reporting bugs and ideas

Use the [issue templates](https://github.com/mpbozentka/Swingstr/issues/new/choose). Please never attach real student videos, names or lesson notes; describe the clip or use one of your own swings.

## Working on the code

You'll need Node.js 22.12 or newer.

```bash
git clone https://github.com/mpbozentka/Swingstr.git
cd Swingstr
npm install
npm run dev          # website at http://localhost:5173
npm run desktop:build  # build and open the desktop app
```

Before opening a pull request, run the same checks that CI runs:

```bash
npm run lint
npm test
npm run build
```

## Pull requests

- Keep each pull request focused on one change, and explain what it does and why.
- Add or update tests in `tests/` when you change logic in `src/utils/` or `electron/`.
- Include a screenshot when the interface changes.
- The website must never save videos or links to a student library; that stays a desktop-only feature (see `AGENTS.md`).
- Don't commit videos, `students.json`, `.env` files or anything from a personal Swingstr Library.

## Releasing (maintainers)

1. Bump `version` in `package.json` on `main`.
2. Draft a new [release](https://github.com/mpbozentka/Swingstr/releases/new) with a tag like `v1.0.1` and publish it.
3. The **Mac app** workflow builds the `.dmg` and attaches it to the release automatically.

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
