// Temporary launch gate while PDF rendering is investigated. Both Hosting
// preview and live releases use production builds, so this cannot be enabled
// by a URL, local storage, or a client-side setting. Keep local development
// available for repairs; admin document/storage maintenance is independent.
// This is a product gate, not a replacement for Firebase access controls.
export const PUBLIC_DOCUMENTS_ENABLED = import.meta.env.DEV;
