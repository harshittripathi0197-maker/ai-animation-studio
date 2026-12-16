/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PLANNER_ENDPOINT?: string;
  readonly VITE_BRIDGE_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
