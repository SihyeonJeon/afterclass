/** Build-time configuration. The only place that reads import.meta.env. */
export const PROXY_URL: string | undefined = import.meta.env.VITE_PROXY_URL;
