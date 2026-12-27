/**
 * graph warnings told to the user. treehouze reports a problem it works around (a link color
 * that is not a CSS color) once per graph through its `onWarning` hook, with the value it
 * rejected. Each report writes one warn entry with the rule to the log and shows a toast keyed
 * by the rule and value (interact/toast.ts `post`), so a second graph reporting the same one
 * (another pane, a remount) replaces it in place. A link color toast names the value and where
 * the vault or the theme sets it, and offers to open t.attr.toml. Once the user dismisses a
 * toast, no graph shows it again that session; the log entry still writes
 */
import { almanac } from '@wikibonsai/synth-core';
import type * as synthesis from '@wikibonsai/synth-core';
import type { GraphWarning } from '@wikibonsai/treehouze-viz';
import type { ToastAction, ToastController } from '$lib/gui/interact/toast';
import type { LinkColorOrigin } from './graph-colors';

const ATTR_FILE: string = almanac.CONST.FILE.ATTRTYPE;

export interface GraphWarningReportDeps {
  toasts: ToastController;
  /** the graph's logger (Graph.svelte's `log.scope('graph')`) */
  log: synthesis.Logger;
  /** the link colors the graph reads now, with where each is set (graph-colors `linkColorOrigins`) */
  linkColorOrigins: () => LinkColorOrigin[];
  /** the toast keys the user dismissed this session, shared by every graph (Graph.svelte's) */
  dismissed: Set<string>;
  /** opens a vault-root config file by name */
  open: (file: string) => Promise<void>;
}

interface WarningText {
  title: string;
  message: string;
}

function warningText(warning: GraphWarning, origins: LinkColorOrigin[]): WarningText {
  if (warning.rule !== 'invalid-link-color') return { title: 'Graph warning', message: warning.message };
  const named: LinkColorOrigin[] = origins.filter((o: LinkColorOrigin): boolean => o.color === warning.value);
  if (named.length === 0) {
    return {
      title: 'A graph link color is not a valid color',
      message: `${warning.message}. Graph link colors come from each wiki attr's color in ${ATTR_FILE} and from the theme.`,
    };
  }
  const where: string = named.map((o: LinkColorOrigin): string => o.origin).join(' and ');
  return {
    title: `Link color "${warning.value}" is not a valid color`,
    message: `It is ${where}. The graph draws those links in their default color.`,
  };
}

/** a link color toast opens t.attr.toml; another rule's toast has no action */
function warningAction(warning: GraphWarning, open: (file: string) => Promise<void>): ToastAction | null {
  if (warning.rule !== 'invalid-link-color') return null;
  return { label: `Open ${ATTR_FILE}`, failTitle: `Could not open ${ATTR_FILE}`, run: () => open(ATTR_FILE) };
}

/** build treehouze's `onWarning`: each warning becomes one warn log entry and, unless dismissed, one toast */
export function createGraphWarningReport(deps: GraphWarningReportDeps): (warning: GraphWarning) => void {
  return (warning: GraphWarning): void => {
    deps.log.warn(`[${warning.rule}]`, warning.message);
    const key: string = `graph-warning:${warning.rule}:${warning.value}`;
    if (deps.dismissed.has(key)) return;
    const text: WarningText = warningText(warning, deps.linkColorOrigins());
    deps.toasts.post(key, {
      title: text.title,
      message: text.message,
      excerpt: null,
      action: warningAction(warning, deps.open),
      ondismiss: (): void => { deps.dismissed.add(key); },
    });
  };
}
