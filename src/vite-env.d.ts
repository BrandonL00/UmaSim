/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Enables verbose local race traces in the browser console during development. */
  readonly VITE_RACE_DEBUG?: string;
}
