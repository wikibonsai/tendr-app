<script lang='ts'>
  // The single mounted host for link hover. Driven by the shared hover service
  // ($lib/gui/interact/hover.ts): renders the rich HoverPreview for live targets and the
  // ZombieHint for creatable ones. Every wikilink surface just calls hover.show/hide;
  // this is the one place the preview/hint is rendered (no per-surface duplication).
  import { kernel } from '@wikibonsai/synth-core';
import { get } from 'svelte/store';

import { almanac } from '@wikibonsai/synth-core';
import { wikirefs } from '@wikibonsai/synth-core';

import { getNavigate, getHover, getSettings, getSynth } from '$lib/gui/context';
import HoverPreview from '$lib/gui/components/widget/HoverPreview.svelte';
import ZombieHint from '$lib/gui/components/element/ZombieHint.svelte';
import { makeResolveMkdnHeader } from '$lib/gui/state';
import { setupMarkdownIt } from '$lib/gui/markdown/markdownit-setup';
import type { PreviewDeps } from '$lib/gui/tools/editor/preview/render';

  const navigate = getNavigate();
  const hover = getHover();
  const settings = getSettings();
  const synth = getSynth();

  // the card body renders like the preview pane (markdown-it + preview/render), on ANY
  // surface: the vault/context views can be viewed with no editor open. the resolvers
  // read live caudex and settings, so one instance serves every hover.
  const renderDeps: PreviewDeps = {
    md: setupMarkdownIt({
      describe: synth.caudex.describeRef,
      vaultPath: () => ((get(settings) as any)?.path as string) || '',
      linkDisplay: () => (get(settings) as Settings).wikilinks?.linkDisplay,
      resolveMkdnHeader: makeResolveMkdnHeader(() => synth.caudex.inst()),
    }),
    openAttr: synth.config.openAttr(),
    describe: synth.caudex.describeRef,
    read: (uri: string): Promise<{ content: string }> => synth.cmd.read(uri, { as: 'uri' }),
  };

  const s = $derived($hover);
  const live = $derived(s.visible && s.nodeState === kernel.TERM.CONCEPT.NODE.STATE.LIVE);
  const creatable = $derived(s.visible && almanac.isCreatable(s.nodeState));

  function treeRel(kind: 'ancestors' | 'children'): string[] {
    if (!live) return [];
    const cdx = synth.caudex.inst();
    if (!cdx) return [];
    const node = cdx.find('filename', s.filename);
    if (!node) return [];
    return (cdx[kind](node.id, { payload: 'filename' }) as string[]) || [];
  }
  const ancestors = $derived(treeRel('ancestors'));
  const children = $derived(treeRel('children'));

  // the ancestor/children bars label filenames per the global display mode, so they match
  // the rendered card body (markdown-it also routes through link-display). REACTIVE: `$derived`
  // on the live setting so toggling title↔filename re-labels the OPEN card (a plain const
  // reading a settings snapshot would leave the bars stale until the next hover).
  const linkMode = $derived(($settings as Settings).wikilinks?.linkDisplay);
  const displayName = $derived.by(() => {
    const mode = linkMode;  // track the mode here so a change yields a fresh fn ref → re-render
    return wikirefs.getHtmlTextResolver((f: string) => synth.caudex.describeRef(f).title, () => mode);
  });
</script>

<HoverPreview
  visible={live}
  x={s.x}
  y={s.y}
  filename={s.filename}
  content={s.content}
  headerAnchor={s.header}
  {ancestors}
  {children}
  {displayName}
  {renderDeps}
  onmouseenter={hover.keepAlive}
  onmouseleave={hover.releaseAlive}
/>
<ZombieHint
  visible={creatable}
  x={s.x}
  y={s.y}
  filename={s.filename}
  onclick={() => { hover.hide(); navigate.openByFilename(s.filename, {}); }}
  onmouseenter={hover.keepAlive}
  onmouseleave={hover.releaseAlive}
/>
