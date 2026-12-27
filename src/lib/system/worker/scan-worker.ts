/**
 * Web Worker for bulk file parsing.
 *
 * Receives raw file contents from the main thread (which handles all I/O
 * through the platform adapter), does the CPU-heavy parsing (wikirefs.scan,
 * caml.load, header extraction), and posts back structured Doc data with each
 * text's parse errors beside it.
 *
 * This keeps the main thread free for UI interactions during initial vault scan.
 */

import './worker-global';
import { myco } from '@wikibonsai/synth-core';

export interface ScanWorkerRequest {
  type: 'parse-files';
  files: Record<string, string>;
}

export interface ScanWorkerResponse {
  type: 'parse-complete';
  parsed: myco.mkdn.ParseAllResult;
}

self.onmessage = (event: MessageEvent<ScanWorkerRequest>) => {
  const { type, files } = event.data;

  if (type === 'parse-files') {
    const parsed: myco.mkdn.ParseAllResult = myco.mkdn.parseAll(files);
    const response: ScanWorkerResponse = { type: 'parse-complete', parsed };
    self.postMessage(response);
  }
};
