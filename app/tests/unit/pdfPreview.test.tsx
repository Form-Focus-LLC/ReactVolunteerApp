import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDocument: vi.fn(),
  logError: vi.fn(),
}));

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: mocks.getDocument,
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/pdf.worker.test.mjs' }));
vi.mock('../../src/utils/logError', () => ({ logError: mocks.logError }));

import PdfPreview from '../../src/components/PdfPreview';

type DeferredRender = {
  promise: Promise<void>;
  resolve: () => void;
  cancel: ReturnType<typeof vi.fn>;
  canvas?: HTMLCanvasElement;
};

function deferredRender(): DeferredRender {
  let resolve = () => {};
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve, cancel: vi.fn() };
}

describe('PdfPreview rendering', () => {
  const contexts = new Map<HTMLCanvasElement, any>();
  let getContextSpy: ReturnType<typeof vi.spyOn>;
  let clientWidthSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    contexts.clear();
    clientWidthSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(900);
    getContextSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
      if (!contexts.has(this)) {
        contexts.set(this, {
          setTransform: vi.fn(),
          fillRect: vi.fn(),
          drawImage: vi.fn(),
          fillStyle: '',
        });
      }
      return contexts.get(this);
    } as typeof HTMLCanvasElement.prototype.getContext);
  });

  afterEach(() => {
    getContextSpy.mockRestore();
    clientWidthSpy.mockRestore();
  });

  it('isolates interrupted page renders and only publishes the current completed page', async () => {
    const tasks = [deferredRender(), deferredRender(), deferredRender()];
    const renderedCanvases: HTMLCanvasElement[] = [];
    let renderIndex = 0;
    const getPage = vi.fn(async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: ({ canvas }: { canvas: HTMLCanvasElement }) => {
        const task = tasks[renderIndex++];
        task.canvas = canvas;
        renderedCanvases.push(canvas);
        return { promise: task.promise, cancel: task.cancel };
      },
    }));
    mocks.getDocument.mockReturnValue({
      promise: Promise.resolve({ numPages: 2, getPage }),
      destroy: vi.fn(),
    });
    const blob = { arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8)) } as unknown as Blob;

    render(<PdfPreview blob={blob} docId="doc-1" title="Restoration plan" />);

    await waitFor(() => expect(renderedCanvases).toHaveLength(1));
    await act(async () => { tasks[0].resolve(); await tasks[0].promise; });

    const visibleCanvas = document.querySelector('canvas');
    expect(visibleCanvas).toBeInstanceOf(HTMLCanvasElement);
    const visibleContext = contexts.get(visibleCanvas as HTMLCanvasElement);
    await waitFor(() => expect(visibleContext.drawImage).toHaveBeenCalledTimes(1));

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /next pdf page/i }));
    await waitFor(() => expect(renderedCanvases).toHaveLength(2));
    expect(screen.getByText(/page 2 of 2/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /previous pdf page/i }));
    await waitFor(() => expect(renderedCanvases).toHaveLength(3));
    expect(tasks[1].cancel).toHaveBeenCalledOnce();

    await act(async () => { tasks[2].resolve(); await tasks[2].promise; });
    await waitFor(() => expect(visibleContext.drawImage).toHaveBeenCalledTimes(2));

    // Even if the cancelled page finishes late, it must not overwrite the
    // page selected after the user navigated back.
    await act(async () => { tasks[1].resolve(); await tasks[1].promise; });
    expect(visibleContext.drawImage).toHaveBeenCalledTimes(2);
    expect(visibleContext.drawImage.mock.calls.map(call => call[0])).toEqual([
      tasks[0].canvas,
      tasks[2].canvas,
    ]);
    expect(new Set(renderedCanvases).size).toBe(3);
  });
});
