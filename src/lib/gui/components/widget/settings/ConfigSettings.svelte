<script lang="ts">
  import { trug, twine } from '@wikibonsai/synth-core';

// Config tab — renders every property of the vault's .tendr/config.{toml,yaml}
  // as a form (booleans → toggles, numbers/strings → inputs, tables → sections),
  // and syncs back to the file on save (reloading the vault config live).
  import { getConfigDraft, getSynth } from '$lib/gui/context';

  import ConfigSyncBadge from '$lib/gui/components/element/ConfigSyncBadge.svelte';

  // the shared config.toml draft (provided by SettingsModal, auto-saved upstream).
  // $derived so refs stay current if the draft reloads; helpers mutate `config` in place.
  const cfg = getConfigDraft();
  let config: Record<string, any> = $derived(cfg.config);
  let format = $derived(cfg.format);
  let status = $derived(cfg.status);
  let dirty = $derived(cfg.dirty);

  // the doctype names a knowtree role (branch/leaf) can map to come from almanac
  // (t.doc.toml), read from the config core.
  const synth = getSynth();
  let docTypes: string[] = $derived(Object.keys(synth.config.docTypeOpts()));
  // keep the configured value selectable even if it names a doctype almanac no longer
  // declares (a stale/hand-edited config), so the <select> never silently blanks it.
  function withCurrent(opts: string[], current: string): string[] {
    return opts.includes(current) ? opts : [current, ...opts];
  }
  let branchRole: string = $derived(trug.readField('branch', 'knowtree.roles', config) || 'index');
  let leafRole: string = $derived(trug.readField('leaf', 'knowtree.roles', config) || 'entry');
</script>

<p class="descr">
  The garden's <code>config.{format}</code> (at the vault root) — settings shared
  across every WikiBonsai tool. Saving writes the file and reloads it live.
</p>

<div class="config-form">
  <!-- lint ([lint]) — general markdown formatting the linter enforces -->
  <h3 class="subhead">Lint <ConfigSyncBadge /></h3>
  <div class="row">
    <label class="lbl" for="cfg-lint-case-file">File case</label>
    <select id="cfg-lint-case-file" value={trug.readField('case_file', 'lint', config) || 'kebab-case'}
      onchange={(e) => trug.setField('case_file', e.currentTarget.value, 'lint', config)}>
      {#each twine.CASES as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <!-- header anchor casing: a slug case (kebab/lower/snake) inserts the html id;
       Title Case keeps the markdown header text verbatim -->
  <div class="row">
    <label class="lbl" for="cfg-lint-case-header">Header case</label>
    <select id="cfg-lint-case-header" value={trug.readField('case_header', 'lint', config) || 'kebab-case'}
      onchange={(e) => trug.setField('case_header', e.currentTarget.value, 'lint', config)}>
      {#each twine.CASES as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <div class="row">
    <label class="lbl" for="cfg-lint-indent-kind">Indent kind</label>
    <select id="cfg-lint-indent-kind" value={trug.readField('indent_kind', 'lint', config) || 'space'}
      onchange={(e) => trug.setField('indent_kind', e.currentTarget.value, 'lint', config)}>
      {#each trug.INDENT_KINDS as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <div class="row">
    <label class="lbl" for="cfg-lint-indent-size">Indent size</label>
    <input id="cfg-lint-indent-size" type="number" min="1"
      disabled={trug.readField('indent_kind', 'lint', config) === 'tab'}
      value={trug.readFieldNumber('indent_size', 2, 'lint', config)}
      oninput={(e) => trug.setFieldNumber('indent_size', e.currentTarget.valueAsNumber || 2, 'lint', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-lint-bullet">Markdown bullet</label>
    <select id="cfg-lint-bullet" value={trug.readField('mkdn_bullet', 'lint', config) || 'dash'}
      onchange={(e) => trug.setField('mkdn_bullet', e.currentTarget.value, 'lint', config)}>
      {#each trug.MKDN_BULLETS as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>

  <!-- attr ([attr]) — attribute serialization: engine + caml line shape.
       NB: title CASE moved to almanac (t.attr.toml title row's `case`) — edit it there,
       not here. -->
  <h3 class="subhead">Attributes <ConfigSyncBadge /></h3>
  <div class="row">
    <label class="lbl" for="cfg-attr-engine">Engine</label>
    <select id="cfg-attr-engine" value={trug.readField('engine', 'attr', config) || 'caml'}
      onchange={(e) => trug.setField('engine', e.currentTarget.value, 'attr', config)}>
      {#each trug.ENGINES as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <!-- [attr.caml] prefix / space / list — shape generated attr lines
       (create-from-doctype, daily note): prefix off drops the leading colon; pretty
       `: key  :: v` (aligned) | pad `: key :: v` | none `:key::v`; list picks
       markdown-bullet vs inline comma values. -->
  <div class="row">
    <label class="lbl" for="cfg-attr-caml-prefix">CAML colon prefix</label>
    <input type="checkbox" class="toggle" id="cfg-attr-caml-prefix"
      checked={trug.readFieldBool('prefix', true, 'attr.caml', config)}
      onchange={(e) => trug.setFieldBool('prefix', e.currentTarget.checked, 'attr.caml', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-attr-caml-space">CAML spacing</label>
    <select id="cfg-attr-caml-space" value={trug.readField('space', 'attr.caml', config) || 'pretty'}
      onchange={(e) => trug.setField('space', e.currentTarget.value, 'attr.caml', config)}>
      {#each trug.CAML_SPACES as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <div class="row">
    <label class="lbl" for="cfg-attr-caml-list">CAML list</label>
    <select id="cfg-attr-caml-list" value={trug.readField('list', 'attr.caml', config) || 'mkdn'}
      onchange={(e) => trug.setField('list', e.currentTarget.value, 'attr.caml', config)}>
      {#each trug.CAML_LISTS as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>

  <!-- knowtree ([knowtree] + [knowtree.roles]) — the tree's root index file, then which
       doctype plays each role: branch (index) docs seed the tree; leaf is the terminal-entry
       doctype. role values are doctype NAMES (from almanac t.doc.toml); defaults index / entry. -->
  <h3 class="subhead">Knowledge Tree <ConfigSyncBadge /></h3>
  <div class="row">
    <label class="lbl" for="cfg-knowtree-root">Root filename</label>
    <input id="cfg-knowtree-root" type="text" spellcheck="false"
      value={trug.readField('root', 'knowtree', config)}
      oninput={(e) => trug.setField('root', e.currentTarget.value, 'knowtree', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-knowtree-branch">Branch doctype</label>
    <select id="cfg-knowtree-branch" value={branchRole}
      onchange={(e) => trug.setField('branch', e.currentTarget.value, 'knowtree.roles', config)}>
      {#each withCurrent(docTypes, branchRole) as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <div class="row">
    <label class="lbl" for="cfg-knowtree-leaf">Leaf doctype</label>
    <select id="cfg-knowtree-leaf" value={leafRole}
      onchange={(e) => trug.setField('leaf', e.currentTarget.value, 'knowtree.roles', config)}>
      {#each withCurrent(docTypes, leafRole) as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <!-- jot ([jot]) — quick-capture target + line shape. Mirrored in the Jot tool tab
       (Tools > Jot), which edits this same config.toml draft. -->
  <h3 class="subhead">Jot <ConfigSyncBadge /></h3>
  <div class="row">
    <label class="lbl" for="cfg-jot-target">Catch-all target</label>
    <select id="cfg-jot-target" value={trug.readField('target', 'jot', config) || 'inbox'}
      onchange={(e) => trug.setField('target', e.currentTarget.value, 'jot', config)}>
      {#each trug.JOT_TARGETS as o (o)}<option value={o}>{o}</option>{/each}
    </select>
  </div>
  <div class="row">
    <label class="lbl" for="cfg-jot-inbox">Inbox note</label>
    <input id="cfg-jot-inbox" type="text" spellcheck="false"
      value={trug.readField('inbox', 'jot', config) || '_jot'}
      oninput={(e) => trug.setField('inbox', e.currentTarget.value, 'jot', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-jot-prefix">Marker prefix</label>
    <input id="cfg-jot-prefix" type="text" spellcheck="false"
      value={trug.readField('prefix', 'jot', config)}
      oninput={(e) => trug.setField('prefix', e.currentTarget.value, 'jot', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-jot-bullet">Bullet</label>
    <input type="checkbox" class="toggle" id="cfg-jot-bullet"
      checked={trug.readFieldBool('bullet', true, 'jot', config)}
      onchange={(e) => trug.setFieldBool('bullet', e.currentTarget.checked, 'jot', config)} />
  </div>
  <div class="row">
    <label class="lbl" for="cfg-jot-pad">Pad blank line</label>
    <input type="checkbox" class="toggle" id="cfg-jot-pad"
      checked={trug.readFieldBool('pad', true, 'jot', config)}
      onchange={(e) => trug.setFieldBool('pad', e.currentTarget.checked, 'jot', config)} />
  </div>
</div>

<div class="config-actions">
  <!-- config.toml auto-saves; this is a status line, not a button -->
  <span class="config-status" class:error={status === 'error'}>
    {#if status === 'saving'}Saving…
    {:else if status === 'error'}Couldn't write config.{format}
    {:else if dirty}Saving…
    {:else if status === 'saved'}Saved ✓
    {/if}
  </span>
</div>

<style>
  .descr {
    margin: 0 0 12px;
    font-size: 0.85rem;
    color: var(--wb-accent-text-color);
  }
  .config-form {
    padding-right: 4px;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 0;
  }
  .row label {
    font-size: 0.85rem;
    color: var(--wb-text-color);
    text-transform: capitalize;
  }
  /* label carrying a trailing sync badge */
  .lbl {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .row input[type="text"],
  .row input[type="number"] {
    flex: 1;
    max-width: 60%;
    padding: 4px 8px;
    font-size: 0.85rem;
    color: var(--wb-text-color);
    background-color: var(--wb-textbox-color);
    border: 1px solid var(--wb-accent-color-light);
    border-radius: 4px;
  }
  /* dropdown visuals (themed chevron etc.) come from the global `select` rule
     in app.css — here only its layout within the row */
  .row select {
    flex: 1;
    max-width: 60%;
  }
  .row input:focus { outline: none; border-color: var(--wb-hover-color); }
  .row input:disabled { opacity: 0.5; cursor: not-allowed; }
  .config-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-height: 1.1rem;
    margin-top: 8px;
  }
  .config-status { font-size: 0.8rem; color: var(--wb-accent-text-color); }
  .config-status.error { color: var(--wb-syntax-error); }
</style>
