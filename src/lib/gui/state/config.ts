/** config store: the Svelte signals for the core config. Reads go to `synth.config` */

import { get, writable } from 'svelte/store';

import { almanac } from '@wikibonsai/synth-core';
import * as synthesis from '@wikibonsai/synth-core';
import * as trug from '@wikibonsai/trug-config';

/** the config file a load failure names (the core puts it in the message), or null */
export function configErrorFile(message: string): string | null {
  const names: string[] = [...trug.CONFIG_FILES, ...almanac.CONST.FILES.DOCTYPE, ...almanac.CONST.FILES.ATTRTYPE].map((file: trug.ConfigFile): string => file.name);
  return names.find((name: string): boolean => message.includes(name)) ?? null;
}

/**
 * a load failure split for display: the summary line (minus the core's `config: ` prefix,
 * which the toast title already says), and the source excerpt the parser points into (its
 * `^` caret only lines up in monospace), or null when there is none
 */
export function configErrorParts(message: string): { head: string; excerpt: string | null } {
  const msg: string = message.replace(/^config: /, '');
  const nl: number = msg.indexOf('\n');
  if (nl === -1) return { head: msg, excerpt: null };
  const excerpt: string = msg.slice(nl + 1).replace(/\s+$/, '');
  return { head: msg.slice(0, nl), excerpt: excerpt || null };
}

/** the signals, made before compose: their onChange goes in as `onConfig` */
export function createConfigSignals() {
  const config = writable<synthesis.VaultConfig | null>(null);
  const loading = writable<boolean>(false);
  // last load failure (a failed reload keeps the prior good config live); every load
  // path surfaces here, a clean load clears it.
  const error = writable<string | null>(null);
  // the toast was dismissed for this failure: a different message or a clean load ends it
  const errorDismissed = writable<boolean>(false);

  return {
    config, loading, error, errorDismissed,
    onChange: (state: synthesis.ConfigState): void => {
      config.set(state.config);
      loading.set(state.loading);
      if (state.error !== get(error)) errorDismissed.set(false);
      error.set(state.error);
    },
  };
}

/** the store components read: the signals only. Config reads go to `synth.config` */
export function createConfigStore(signals: ReturnType<typeof createConfigSignals>) {
  const { config, loading, error, errorDismissed } = signals;

  return { subscribe: config.subscribe, loading, error, errorDismissed };
}
