/**
 * Basic TOML syntax highlighting for CodeMirror 6 via StreamLanguage.
 *
 * Handles: [tables], [[array-tables]], key = value, "strings",
 * 'literal strings', # comments, numbers, booleans, dates.
 */

import { StreamLanguage } from '@codemirror/language';
import type { StringStream, StreamParser } from '@codemirror/language';

interface TomlState {
  inString: false | '"' | "'";
  inMultiString: false | '"""' | "'''";
}

const tomlParser: StreamParser<TomlState> = {
  startState(): TomlState {
    return { inString: false, inMultiString: false };
  },

  token(stream: StringStream, state: TomlState): string | null {
    // multi-line strings
    if (state.inMultiString) {
      const delim: string = state.inMultiString;
      while (!stream.eol()) {
        if (stream.match(delim)) {
          state.inMultiString = false;
          return 'string';
        }
        stream.next();
      }
      return 'string';
    }

    // single-line string continuation
    if (state.inString) {
      const quote: string = state.inString;
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') {
          stream.next(); // skip escaped char
        } else if (ch === quote) {
          state.inString = false;
          return 'string';
        }
      }
      return 'string';
    }

    // skip whitespace
    if (stream.eatSpace()) return null;

    // comments
    if (stream.match('#')) {
      stream.skipToEnd();
      return 'comment';
    }

    // array of tables [[...]]
    if (stream.match('[[')) {
      while (!stream.eol() && !stream.match(']]')) {
        stream.next();
      }
      return 'heading';
    }

    // tables [...]
    if (stream.match('[')) {
      while (!stream.eol() && !stream.match(']')) {
        stream.next();
      }
      return 'heading';
    }

    // multi-line strings
    if (stream.match('"""')) {
      state.inMultiString = '"""';
      return 'string';
    }
    if (stream.match("'''")) {
      state.inMultiString = "'''";
      return 'string';
    }

    // strings
    if (stream.match('"')) {
      state.inString = '"';
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') {
          stream.next();
        } else if (ch === '"') {
          state.inString = false;
          return 'string';
        }
      }
      return 'string';
    }
    if (stream.match("'")) {
      state.inString = "'";
      while (!stream.eol()) {
        if (stream.next() === "'") {
          state.inString = false;
          return 'string';
        }
      }
      return 'string';
    }

    // booleans
    if (stream.match(/^true\b/) || stream.match(/^false\b/)) {
      return 'bool';
    }

    // dates/times (ISO 8601)
    if (stream.match(/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?/)) {
      return 'number';
    }

    // numbers (int, float, hex, oct, bin, inf, nan)
    if (stream.match(/^[+-]?(inf|nan)\b/)) return 'number';
    if (stream.match(/^0x[0-9a-fA-F_]+/)) return 'number';
    if (stream.match(/^0o[0-7_]+/)) return 'number';
    if (stream.match(/^0b[01_]+/)) return 'number';
    if (stream.match(/^[+-]?\d[\d_]*(\.\d[\d_]*)?([eE][+-]?\d[\d_]*)?/)) return 'number';

    // equals sign
    if (stream.match('=')) return 'operator';

    // punctuation
    if (stream.match(/^[{}[\],]/)) return 'punctuation';

    // dotted keys and bare keys
    if (stream.match('.')) return 'punctuation';

    // bare key (letters, digits, dashes, underscores)
    if (stream.match(/^[A-Za-z0-9_-]+/)) {
      // peek ahead: if next non-whitespace is = or ., it's a key
      const rest: string = stream.string.slice(stream.pos);
      if (/^\s*[=.]/.test(rest)) {
        return 'propertyName';
      }
      return null;
    }

    stream.next();
    return null;
  },

  // ⌘/ (toggleComment, from defaultKeymap) reads this to know TOML uses `#` line comments.
  languageData: {
    commentTokens: { line: '#' },
  },
};

export const tomlLanguage = StreamLanguage.define(tomlParser);
