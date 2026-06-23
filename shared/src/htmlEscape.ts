// utils/htmlEscape.js  (NEW)
export const escapeHtml = (s) => String(s ?? '')
  .replace(/&/g, '&amp;')   // must be first
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')  
  .replace(/'/g, '&#39;');