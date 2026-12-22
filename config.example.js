/**
 * EnrollIQ — JsonPowerDB Configuration Example
 *
 * SECURITY NOTICE:
 * 1. Never commit an actual connection token to GitHub or any public repository.
 * 2. Keep the placeholder below as-is in version control.
 * 3. Configure your real token at runtime using the "Connection Settings" modal
 *    in the UI (stored only in browser sessionStorage for the active tab).
 * 4. Remember: Any token used directly in frontend JavaScript can still be inspected
 *    by anyone using browser DevTools. A backend proxy is required for true secrecy.
 */
window.ENROLLIQ_CONFIG = {
  baseUrl: "https://api.login2explore.com:5577",
  dbName: "SCHOOL-DB",
  relName: "STUDENT-TABLE",
  primaryKey: "Roll-No",
  token: "YOUR_JPDB_CONNECTION_TOKEN"
};
