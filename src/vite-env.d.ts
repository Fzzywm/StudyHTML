/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STUDYHTML_PLATFORM?: 'web' | 'android';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
