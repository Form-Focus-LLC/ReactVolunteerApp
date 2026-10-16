# React + Vite

## Document feature launch gate

Public documents are temporarily disabled in production builds, including the
stable `dev` Hosting preview, while the PDF rendering issue is investigated.
`src/features.ts` enables them only on the local Vite development server.
Deployed builds omit the Documents navigation, viewer, profile uploads, and
document listing requests; old document page URLs redirect to Home.

Admin document and Storage maintenance remain available. This is a UI feature
gate, not a privacy change: it does not delete files, unpublish documents, revoke
download URLs, or change Firebase permissions. Repair and verify PDF rendering
before removing the gate. Production-build E2E tests cover the disabled state;
unit/integration tests retain coverage for local document functionality.

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.
