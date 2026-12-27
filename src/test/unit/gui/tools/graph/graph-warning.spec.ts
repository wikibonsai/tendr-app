/**
 * graph warnings told to the user (graph-warning.ts). A real treehouze graph drawn with the
 * vault's link colors (Graph.svelte's color options) reports a color that is not a CSS color
 * through onWarning. The report shows one toast that names the warning's value and where it is
 * set, with an action that opens t.attr.toml, and writes one warn entry with the rule to the
 * app log. A good color reports nothing. A redraw or a color change on the same graph does not
 * report again; a second graph (another pane, a remount) reports into the same toast. The specs
 * share one dismissed set per test, as every graph in a session shares Graph.svelte's: once the
 * user dismisses a value's toast, a new graph logs it again and shows no toast
 */
import { describe, it, expect, vi, afterAll, beforeEach, afterEach } from 'vitest';
import { get } from 'svelte/store';
import { createTreeHouze, type GraphWarning, type TreeHouze } from '@wikibonsai/treehouze-viz';
import { buildData, type GraphData } from '@wikibonsai/treehouze-viz/data';
import { createToasts, type ToastController, type Toast, type ToastKind } from '$lib/gui/interact/toast';
import { getLogEntries, log, type LogEntry } from '$lib/system/logger';
import { buildGraphColors, linkColorOrigins, type GraphColorsDeps, type LinkColorOrigin } from '$lib/gui/tools/graph/graph-colors';
import { createGraphWarningReport } from '$lib/gui/tools/graph/graph-warning';

// treehouze probes a canvas when it loads, so the stub goes in before the imports
const getContext: typeof HTMLCanvasElement.prototype.getContext = vi.hoisted(() => {
  const real: typeof HTMLCanvasElement.prototype.getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = noopContext as unknown as typeof real;
  return real;
});

type Shown = [ToastKind, string, string];
type Logged = [string, string, unknown[]];

interface Vault {
  /** t.attr.toml's attrs */
  attrs: Record<string, { type?: string; color?: string }>;
  /** the theme's CSS variables */
  vars: Record<string, string>;
}

interface Seen {
  toasts: Shown[];
  log: Logged[];
}

/** jsdom has no canvas context: one whose every member is a no-op lets treehouze draw */
function noopContext(): unknown {
  const ctx: unknown = new Proxy((): unknown => ctx, {
    get: (): unknown => ctx,
    set: (): boolean => true,
    apply: (): unknown => ctx,
  });
  return ctx;
}

describe('createGraphWarningReport', () => {

  let toasts: ToastController;
  let graphs: TreeHouze[];
  let consoleWarn: ReturnType<typeof vi.spyOn>;
  /** the session's dismissed warnings, shared by every graph in a test */
  let dismissed: Set<string>;
  /** opens a vault-root config file by name */
  let open: ReturnType<typeof vi.fn<(file: string) => Promise<void>>>;

  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = getContext;
  });

  beforeEach(() => {
    toasts = createToasts();
    graphs = [];
    consoleWarn = vi.spyOn(console, 'warn').mockImplementation((): void => undefined);
    dismissed = new Set();
    open = vi.fn<(file: string) => Promise<void>>(async (): Promise<void> => undefined);
  });

  afterEach(() => {
    for (const th of graphs) th.graph?._destructor();
    document.body.replaceChildren();
    consoleWarn.mockRestore();
  });

  function colorsDeps(vault: Vault): GraphColorsDeps {
    return {
      cssVar: (name: string): string => vault.vars[name] ?? '',
      docTypeOpts: () => ({}),
      attrTypeMap: () => vault.attrs,
      dark: false,
    };
  }

  /** note "a" cites "b" (a `cites` attr link) and links "c" (a plain wikilink) */
  function notes(): GraphData {
    return buildData([
      { id: 'a', label: 'a', edges: [{ target: 'b', kind: 'attr', type: 'cites' }, { target: 'c', kind: 'link' }] },
      { id: 'b', label: 'b' },
      { id: 'c', label: 'c' },
    ]);
  }

  /** draw a real treehouze graph with Graph.svelte's color options and warning report */
  function drawGraph(vault: Vault): TreeHouze {
    const wrap: HTMLDivElement = document.createElement('div');
    const div: HTMLDivElement = document.createElement('div');
    wrap.appendChild(div);
    document.body.appendChild(wrap);
    const colors: ReturnType<typeof buildGraphColors> = buildGraphColors(colorsDeps(vault));
    const th: TreeHouze = createTreeHouze(wrap, div, {
      colors: colors.colors,
      node: colors.node,
      link: colors.link,
      linkpalette: false,
      linktypechips: 'schema',
      ctrls: { dim: '2d' },
      onWarning: createGraphWarningReport({
        toasts,
        log: log.scope('graph'),
        linkColorOrigins: () => linkColorOrigins(colorsDeps(vault)),
        dismissed,
        open,
      }),
    });
    graphs.push(th);
    th.draw(notes());
    return th;
  }

  function seen(): Seen {
    return {
      toasts: get(toasts.toasts).map((t: Toast): Shown => [t.kind, t.title, t.message]),
      log: getLogEntries().map((e: LogEntry): Logged => [e.level, e.tag, e.args]),
    };
  }

  const testGraphs = (params: { vaults: Vault[]; expected: Seen }) => (): void => {
    for (const vault of params.vaults) drawGraph(vault);
    expect(seen()).toEqual(params.expected);
  };

  function reportWith(origins: LinkColorOrigin[]): (warning: GraphWarning) => void {
    return createGraphWarningReport({
      toasts,
      log: log.scope('graph'),
      linkColorOrigins: () => origins,
      dismissed,
      open,
    });
  }

  /** the one toast showing now */
  function shownToast(): Toast {
    const shown: Toast[] = get(toasts.toasts);
    expect(shown).toHaveLength(1);
    return shown[0];
  }

  const testReport = (params: { origins: LinkColorOrigin[]; warning: GraphWarning; expected: Seen }) => (): void => {
    reportWith(params.origins)(params.warning);
    expect(seen()).toEqual(params.expected);
  };

  describe('a graph drawn with the vault\'s link colors', () => {

    it('a bad attr color shows one toast naming the color and its attr in t.attr.toml, and one warn log entry with the rule', testGraphs({
      vaults: [{ attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} }],
      expected: {
        toasts: [['failure', 'Link color "#zz0000" is not a valid color', 'It is the color of the "cites" attr in t.attr.toml. The graph draws those links in their default color.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']]],
      },
    }));

    it('a bad theme link color names its theme variable', testGraphs({
      vaults: [{ attrs: { cites: { type: 'wiki' } }, vars: { '--wb-link-attr': 'red; x: y' } }],
      expected: {
        toasts: [['failure', 'Link color "red; x: y" is not a valid color', 'It is the theme\'s --wb-link-attr color. The graph draws those links in their default color.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'link color "red; x: y" is not a CSS color; its default applies']]],
      },
    }));

    it('one bad value set in two places shows one toast naming both', testGraphs({
      vaults: [{ attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: { '--wb-link-link': '#zz0000' } }],
      expected: {
        toasts: [['failure', 'Link color "#zz0000" is not a valid color', 'It is the color of the "cites" attr in t.attr.toml and the theme\'s --wb-link-link color. The graph draws those links in their default color.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']]],
      },
    }));

    it('good link colors show no toast and write no log entry', testGraphs({
      vaults: [{ attrs: { cites: { type: 'wiki', color: '#00f' } }, vars: { '--wb-link-link': 'rgb(0, 128, 0)' } }],
      expected: { toasts: [], log: [] },
    }));

    it('a second graph with the same bad color (another pane, a remount) keeps one toast and logs again', testGraphs({
      vaults: [
        { attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} },
        { attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} },
      ],
      expected: {
        toasts: [['failure', 'Link color "#zz0000" is not a valid color', 'It is the color of the "cites" attr in t.attr.toml. The graph draws those links in their default color.']],
        log: [
          ['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']],
          ['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']],
        ],
      },
    }));

    it('a redraw and a theme or config color change on the same graph do not report the color again', () => {
      const vault: Vault = { attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} };
      const th: TreeHouze = drawGraph(vault);
      th.draw(notes());
      const colors: ReturnType<typeof buildGraphColors> = buildGraphColors(colorsDeps(vault));
      th.setColors(colors.colors, colors.node, colors.link);
      expect({ toasts: seen().toasts.length, log: seen().log.length }).toEqual({ toasts: 1, log: 1 });
    });

    it('a toast the user dismissed stays dismissed for the session: a new graph with the color logs it and shows no toast', () => {
      const vault: Vault = { attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} };
      drawGraph(vault);
      toasts.dismiss(shownToast().id);
      drawGraph(vault);
      expect(seen()).toEqual({
        toasts: [],
        log: [
          ['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']],
          ['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']],
        ],
      });
    });

    it('a dismissal holds only for its value: a new graph with another bad color shows its toast', () => {
      drawGraph({ attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} });
      toasts.dismiss(shownToast().id);
      drawGraph({ attrs: { cites: { type: 'wiki', color: '#yy0000' } }, vars: {} });
      expect(seen().toasts).toEqual([
        ['failure', 'Link color "#yy0000" is not a valid color', 'It is the color of the "cites" attr in t.attr.toml. The graph draws those links in their default color.'],
      ]);
    });

    it('the link color toast offers to open t.attr.toml, and its action opens it', async () => {
      drawGraph({ attrs: { cites: { type: 'wiki', color: '#zz0000' } }, vars: {} });
      const toast: Toast = shownToast();
      expect({ label: toast.action?.label, failTitle: toast.action?.failTitle }).toEqual({ label: 'Open t.attr.toml', failTitle: 'Could not open t.attr.toml' });
      await toasts.act(toast.id);
      expect(open.mock.calls).toEqual([['t.attr.toml']]);
    });

  });

  describe('a warning reported with the link color origins given', () => {

    it('the toast names the warning\'s value and its origin, whatever the message text says', testReport({
      origins: [{ color: '#zz0000', origin: 'the color of the "cites" attr in t.attr.toml' }],
      warning: { rule: 'invalid-link-color', message: 'a link color is not a CSS color', value: '#zz0000' },
      expected: {
        toasts: [['failure', 'Link color "#zz0000" is not a valid color', 'It is the color of the "cites" attr in t.attr.toml. The graph draws those links in their default color.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'a link color is not a CSS color']]],
      },
    }));

    it('a message that quotes a set color does not name it when the value differs', testReport({
      origins: [{ color: '#zz0000', origin: 'the color of the "cites" attr in t.attr.toml' }],
      warning: { rule: 'invalid-link-color', message: 'link color "#zz0000" is not a CSS color; its default applies', value: '#yy0000' },
      expected: {
        toasts: [['failure', 'A graph link color is not a valid color', 'link color "#zz0000" is not a CSS color; its default applies. Graph link colors come from each wiki attr\'s color in t.attr.toml and from the theme.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']]],
      },
    }));

    it('a link color warning that names no set color still says where link colors come from', testReport({
      origins: [],
      warning: { rule: 'invalid-link-color', message: 'link color "#zz0000" is not a CSS color; its default applies', value: '#zz0000' },
      expected: {
        toasts: [['failure', 'A graph link color is not a valid color', 'link color "#zz0000" is not a CSS color; its default applies. Graph link colors come from each wiki attr\'s color in t.attr.toml and from the theme.']],
        log: [['warn', '[graph]', ['[invalid-link-color]', 'link color "#zz0000" is not a CSS color; its default applies']]],
      },
    }));

    it('a warning with another rule shows its message as is and logs its rule', testReport({
      origins: [],
      warning: { rule: 'graph-test-rule', message: 'a problem the graph works around', value: 'x' },
      expected: {
        toasts: [['failure', 'Graph warning', 'a problem the graph works around']],
        log: [['warn', '[graph]', ['[graph-test-rule]', 'a problem the graph works around']]],
      },
    }));

    it('a warning with another rule offers no action', () => {
      reportWith([])({ rule: 'graph-test-rule', message: 'a problem the graph works around', value: 'x' });
      expect(shownToast().action).toBeNull();
    });

  });

  describe('failure', () => {

    it('a failed open of t.attr.toml shows its own failure toast with the error message', async () => {
      open.mockRejectedValueOnce(new Error('t.attr.toml is not in the vault'));
      reportWith([])({ rule: 'invalid-link-color', message: 'link color "#zz0000" is not a CSS color; its default applies', value: '#zz0000' });
      await toasts.act(shownToast().id);
      expect(seen().toasts).toContainEqual(['failure', 'Could not open t.attr.toml', 't.attr.toml is not in the vault']);
    });

  });

});
