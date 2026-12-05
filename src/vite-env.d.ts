/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_URL: string;
  readonly VITE_PORT: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_SMARTCAPTCHA_SITE_KEY?: string;
  readonly VITE_API_PROXY_TARGET?: string;
  readonly VITE_API_MOCKS?: string;
  readonly VITE_MOCK_SEARCH_SCENARIO?: string;
  readonly VITE_MOCK_AUTH_SCENARIO?: string;
}

interface ImportMeta {
  readonly env: Readonly<ImportMetaEnv>;
}
