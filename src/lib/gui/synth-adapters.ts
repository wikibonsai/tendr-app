/**
 * synth adapters — the app's bridges onto synth-core's composed command surface
 * (synth.cmd.*). Consumers keep a structural `createDoc` dep; the layout supplies the
 * adapter, which routes through the add command and adds the app's daily rule.
 *
 * createAddDoc — the one doctype-aware create path (links, wizard, daily, file tree,
 * knowtree, jot). The command PLANS (doctype resolve + scaffold + placement), the facade's
 * executor APPLIES through fileOps.create. Collision: cmd.add answers
 * `status: 'exists'` as DATA; the adapter re-throws the DuplicateFilenameError
 * consumers already handle (nav's confirm → "Open existing").
 * D1 (one daily per day): the divert hook runs HERE, before the command, over the
 * create planner's candidate-address set, so the wizard and every other create path
 * enforce one-per-day
 */
import * as synthesis from '@wikibonsai/synth-core';
import type { kernel, ripple } from '@wikibonsai/synth-core';

import { dailyBeforeCreate } from '$lib/gui/tools/daily/daily';
import type { DailyRuleDeps } from '$lib/gui/tools/daily/daily';

/** the createDoc shape consumers depend on structurally (nav, file tree, wizard, jot, daily) */
export type CreateDocFn = (
  name: string,
  opts?: { doctype?: string; parentDir?: string },
) => Promise<ripple.CreatedDoc>;

/** the context-provided FileOps: synth-core's coordinator + the createDoc adapter */
export type AppFileOps = synthesis.FileOps & {
  createDoc: CreateDocFn;
};

export interface AddDocDeps {
  cmd: { add: kernel.Cmds['add'] };
  /**
   * resolve a filename to its doctype (prefix > attr > path): the D1 rule needs the
   * doctype BEFORE the command plans
   */
  resolveDocType: (filename: string) => string | undefined;
  daily: DailyRuleDeps;
}

export function createAddDoc(deps: AddDocDeps): CreateDocFn {
  const dailyRule = dailyBeforeCreate(deps.daily);
  return async (name: string, opts?: { doctype?: string; parentDir?: string }): Promise<ripple.CreatedDoc> => {
    // add creates a doc, even under a media-looking name: no doctype means the root type
    const doctype: string = opts?.doctype ?? deps.resolveDocType(name) ?? synthesis.almanac.CONST.DEFAULT.NODETYPE;
    const diverted: ripple.BeforeCreateResult = dailyRule(doctype, name);
    if (diverted?.divert) {
      return { path: diverted.divert.path, filename: diverted.divert.filename, diverted: true };
    }
    // an explicit folder (file-tree create) is authoritative: pass it as the verbatim uri
    const uri: string | undefined = opts?.parentDir ? `${opts.parentDir}/${name}.md` : undefined;
    const res: synthesis.AddResult = await deps.cmd.add(name, { doctype: opts?.doctype, uri });
    if (res.status === 'exists') {
      throw new synthesis.DuplicateFilenameError(res.name, res.uri, uri ?? res.uri);
    }
    return { path: res.uri, filename: res.name };
  };
}
