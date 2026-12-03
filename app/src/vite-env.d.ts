/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the fetch proxy. Unset or empty means the Proxy_Adapter is not offered. */
  readonly VITE_PROXY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
