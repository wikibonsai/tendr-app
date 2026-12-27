/**
 * graph redraw failure reporting (graph-redraw.ts). A treehouze draw that throws reaches the
 * user as one failure toast with the error's message, and the error itself (its stack) reaches
 * the console. A run of failing redraws (the autosync timer ticking into the same fault) shows
 * one toast, not one per tick; a redraw that works clears it, and the next fault shows again
 */
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { get } from 'svelte/store';
import { createToasts, type ToastController, type Toast } from '$lib/gui/interact/toast';
import { createGraphRedraw } from '$lib/gui/tools/graph/graph-redraw';

interface Data {
  nodes: string[];
}

const DATA: Data = { nodes: ['alpha'] };

describe('createGraphRedraw', () => {

  let toasts: ToastController;
  let draw: Mock<(data: Data) => void>;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    toasts = createToasts();
    draw = vi.fn((_data: Data): void => undefined);
    consoleError = vi.spyOn(console, 'error').mockImplementation((): void => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  function redraw(): (data: Data) => boolean {
    return createGraphRedraw<Data>({ draw, failure: toasts.standing('graph-draw', 'Could not draw the graph') });
  }

  function failing(message: string): Error {
    const error: Error = new Error(message);
    draw.mockImplementation((): void => { throw error; });
    return error;
  }

  it('a draw that lands returns true, draws the data, and raises no toast', () => {
    expect(redraw()(DATA)).toBe(true);
    expect(draw).toHaveBeenCalledWith(DATA);
    expect(get(toasts.toasts)).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('a draw that throws returns false and shows one failure toast with the error message', () => {
    failing('WebGL context lost');
    expect(redraw()(DATA)).toBe(false);
    const shown: Toast[] = get(toasts.toasts);
    expect(shown.map((t: Toast): [string, string, string] => [t.kind, t.title, t.message])).toEqual([
      ['failure', 'Could not draw the graph', 'WebGL context lost'],
    ]);
  });

  it('the thrown error itself reaches the console, so its stack is there', () => {
    const error: Error = failing('WebGL context lost');
    redraw()(DATA);
    const logged: unknown[][] = consoleError.mock.calls;
    expect(logged.some((args: unknown[]): boolean => args.includes(error))).toBe(true);
    expect(error.stack).toBeTruthy();
  });

  it('a failure that repeats on every tick shows one toast and logs once, not per tick', () => {
    failing('WebGL context lost');
    const run: (data: Data) => boolean = redraw();
    expect([run(DATA), run(DATA), run(DATA)]).toEqual([false, false, false]);
    expect(get(toasts.toasts)).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it('a redraw that works again clears the toast, and the next fault shows it again', () => {
    const run: (data: Data) => boolean = redraw();
    failing('WebGL context lost');
    run(DATA);
    expect(get(toasts.toasts)).toHaveLength(1);

    draw.mockImplementation((_data: Data): void => undefined);
    expect(run(DATA)).toBe(true);
    expect(get(toasts.toasts)).toEqual([]);

    failing('WebGL context lost again');
    expect(run(DATA)).toBe(false);
    expect(get(toasts.toasts).map((t: Toast): string => t.message)).toEqual(['WebGL context lost again']);
  });

  it('a non-Error throw still reaches the user as text', () => {
    draw.mockImplementation((): void => { throw 'draw refused'; });
    expect(redraw()(DATA)).toBe(false);
    expect(get(toasts.toasts).map((t: Toast): string => t.message)).toEqual(['draw refused']);
  });

});
