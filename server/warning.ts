// Lightweight handler to filter noisy deprecation warnings (e.g., DEP0040 from built-in `punycode`).
// This prevents the Netlify function logs from being flooded by known, non-actionable warnings.
// Keep this small and conservative: only swallow the specific deprecation code and still log others.
if (typeof process !== "undefined" && typeof process.on === "function") {
  process.on("warning", (warning: any) => {
    try {
      // Suppress only the punycode deprecation which is emitted as DEP0040.
      if (warning && warning.code === "DEP0040") {
        // Optionally log a single-line note so we know it was intentionally suppressed
        console.debug("Suppressed deprecation warning DEP0040 (punycode)");
        return;
      }
    } catch (e) {
      // ignore handler errors
    }

    // For all other warnings, preserve normal logging with stack.
    try {
      if (warning && warning.stack) {
        console.warn(warning.stack);
      } else if (warning && warning.name && warning.message) {
        console.warn(`${warning.name}: ${warning.message}`);
      } else {
        console.warn(warning);
      }
    } catch (e) {
      // final fallback
      console.warn(warning);
    }
  });
}
