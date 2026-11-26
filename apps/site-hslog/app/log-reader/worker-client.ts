import type {
  ReaderWorkerRequest,
  ReaderWorkerResponse,
} from './protocol';

/** Tracks one unresolved request until its Worker response arrives. */
interface PendingRequest {
  resolve: (response: ReaderWorkerResponse) => void;
  reject:  (error: Error) => void;
}

/** Creates the page's Worker and matches replies to their pending requests. */
export function createReaderWorkerClient() {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<string, PendingRequest>();

  /** Resolves or rejects the caller that owns a Worker response. */
  function receiveResponse(response: ReaderWorkerResponse): void {
    const request = pending.get(response.requestId);

    if (!request) {
      return;
    }

    pending.delete(response.requestId);

    if (response.type === 'error') {
      request.reject(new Error(response.code));
      return;
    }

    request.resolve(response);
  }

  worker.addEventListener('message', (event: MessageEvent<ReaderWorkerResponse>) => {
    receiveResponse(event.data);
  });

  /** Sends one file or stream-page request to the local Worker. */
  function send(request: ReaderWorkerRequest): Promise<ReaderWorkerResponse> {
    return new Promise((resolve, reject) => {
      pending.set(request.requestId, { resolve, reject });

      try {
        worker.postMessage(request);
      } catch (error) {
        pending.delete(request.requestId);
        reject(error instanceof Error ? error : new Error('Worker request failed'));
      }
    });
  }

  /** Terminates parsing and clears file contents when the reader closes. */
  function dispose(): void {
    worker.terminate();

    for (const request of pending.values()) {
      request.reject(new Error('Worker closed'));
    }

    pending.clear();
  }

  return { send, dispose };
}
