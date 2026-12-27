// markdown-it plugins that ship no type declarations.
declare module 'markdown-it-front-matter' {
  import type MarkdownIt from 'markdown-it';
  const plugin: (md: MarkdownIt, cb: (frontMatter: string) => void) => void;
  export default plugin;
}
declare module 'markdown-it-task-lists' {
  import type MarkdownIt from 'markdown-it';
  const plugin: (md: MarkdownIt, opts?: Record<string, unknown>) => void;
  export default plugin;
}
declare module 'markdown-it-mark' {
  import type MarkdownIt from 'markdown-it';
  const plugin: (md: MarkdownIt) => void;
  export default plugin;
}
