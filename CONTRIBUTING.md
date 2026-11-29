# Contributing

Thank you for helping Friends of Tillery Fields.

## Contribution workflow

1. Fork the repository on GitHub.
2. Clone your fork and create a focused branch from the latest `dev` branch.
3. Make the change without adding credentials, production data, or local
   environment files.
4. Run the relevant lint, type-check, unit, rules, and browser tests.
5. Push the branch to your fork.
6. Open a pull request from your branch to this repository's `dev` branch.

Describe the problem, the change, and the validation performed. Keep unrelated
changes out of the pull request. User-facing or security-sensitive behavior
should include regression coverage.

All protected branches require the repository's `Quality gate` to pass and all
review conversations to be resolved. Contributors cannot merge into `dev`,
`staging`, or `main` unless a maintainer grants them write access. Maintainers
decide whether and when a pull request is merged and promote tested changes
through `staging` to `main`. The required gate accepts promotion pull requests
to `staging` only from this repository's `dev` branch, and pull requests to
`main` only from this repository's `staging` branch.

Workflows from outside collaborators require maintainer approval before they
run. Unapproved fork pull requests therefore do not consume Actions time.

## Development setup

Use Node.js 22, npm 10 or later, and Java 21 for Firebase emulator tests. From
the repository root:

```bash
npm ci
npm run preview:local
```

Useful checks:

```bash
npm run lint
npm run typecheck
npm test
npm run test:rules
```

The full browser/callable suite runs in GitHub Actions. Focused browser suites
can also be selected through the `E2E_FILE` environment variable documented in
the development guides.

## Security and privacy

Never commit API keys, SMTP credentials, service-account keys, access tokens,
real volunteer data, or production exports. Use synthetic `example.test`
addresses and the local emulator project for tests.

Do not disclose a suspected vulnerability in a public issue or pull request.
Follow [`SECURITY.md`](SECURITY.md) instead.

## License

By contributing, you agree that your contribution is licensed under the
repository's [MIT License](LICENSE).
