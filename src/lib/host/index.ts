/**
 * host/ — platform-specific interfacing (Tauri): the concrete ADAPTERS that implement
 * the system/ platform PORT (PlatformAdapter). The composition root (+layout) imports the
 * concrete adapter and injects it everywhere (stores take it as a parameter, components
 * read it from context), so swapping platforms is a host/-only concern and there is no
 * ambient platform global to mutate
 */

export { tauriPlatform } from './tauri-env';
export { ipcCountsReader } from './ipc-count';
