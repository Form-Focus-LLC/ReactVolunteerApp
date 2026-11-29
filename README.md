# Friends of Tillery Fields

This repository contains the web and desktop software used by Friends of
Tillery Fields to coordinate volunteers, events, community updates, documents,
polls, notifications, and administrative work.

The project is a TypeScript monorepo with four workspaces:

- `app`: React/Vite public and administrator web application
- `functions`: Firebase Cloud Functions backend
- `shared`: code shared by the web, backend, and desktop applications
- `desktop`: Electron administrator application

Production data, service-account keys, provider credentials, and local
environment files do not belong in the repository.

## Local development

Prerequisites:

- Node.js 22
- npm 10 or later
- Java 21 for the Firebase emulators

Install the locked dependencies from the repository root:

```bash
npm ci
```

Start the disposable local preview:

```bash
npm run preview:local
```

The command prints a loopback URL and runs the application against the local
`demo-watershed` Firebase emulators. It does not use production accounts or
production data. See [`app/README.md`](app/README.md) for the preview behavior
and [`docs/DEVELOPMENT_FIREBASE.md`](docs/DEVELOPMENT_FIREBASE.md) for the
isolated hosted development environment.

## Validation

Common checks include:

```bash
npm run lint
npm run typecheck
npm test
npm run test:rules
```

The protected GitHub workflow runs the complete required gate, including
browser and callable integration suites, before a pull request can be merged.

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md).
External contributors normally fork the repository and open a pull request
against `dev`. Maintainers review and promote tested changes through `staging`
to `main`. Workflows from outside collaborators start only after a maintainer
approves the run, so an unapproved fork cannot consume Actions time.

Report security vulnerabilities privately as described in
[`SECURITY.md`](SECURITY.md), not in a public issue.

## License

Licensed under the [MIT License](LICENSE).
