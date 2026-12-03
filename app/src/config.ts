/**
 * Build-time configuration. The only place that reads import.meta.env. `vite.config.ts` has
 * already validated the value with `core/src/proxy-config.ts` and put the result in
 * `import.meta.env.VITE_PROXY_URL` (empty when no proxy is configured).
 */
const raw: string | undefined = import.meta.env.VITE_PROXY_URL;
export const PROXY_URL: string | undefined = typeof raw === "string" && raw.trim() !== "" ? raw : undefined;
