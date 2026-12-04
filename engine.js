const workerURL = new URL(
  './vendor/stockfish-18/stockfish-18-lite-single.js',
  import.meta.url,
);
const PV =
  /\bdepth (\d+).*?\bmultipv (\d+).*?\bscore (cp|mate) (-?\d+).*?\bpv (.+)/;

export class Engine {
  worker = null;
  pending = null;

  cancel(error = new Error('cancelled')) {
    if (!this.pending) return;
    const request = this.pending;
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
    clearTimeout(request.timer);
    request.reject(error);
  }

  async search(fen, count, ms, depth, root = '', startupMs = 25000) {
    this.cancel();
    return new Promise((resolve, reject) => {
      const fresh = !this.worker;
      if (fresh) {
        const worker = new Worker(workerURL);
        this.worker = worker;
        worker.onmessage = ({ data }) => {
          if (this.worker !== worker) return;
          for (const raw of String(data).split('\n')) this.message(raw.trim());
        };
        worker.onerror = () => {
          if (this.worker !== worker) return;
          this.cancel(new Error('Stockfish worker failed'));
          worker.terminate();
          this.worker = null;
        };
      }
      this.pending = {
        resolve,
        reject,
        fen,
        count,
        ms,
        depth,
        root,
        lines: new Map(),
        phase: fresh ? 'uci' : 'ready',
        timer: setTimeout(
          () => this.cancel(new Error('Stockfish startup timed out')),
          startupMs,
        ),
      };
      this.worker.postMessage(fresh ? 'uci' : 'isready');
    });
  }

  message(line) {
    const request = this.pending;
    if (!request) return;
    if (line === 'uciok' && request.phase === 'uci') {
      request.phase = 'ready';
      this.worker.postMessage('setoption name Hash value 8');
      this.worker.postMessage('isready');
    }
    if (line === 'readyok' && request.phase === 'ready') {
      request.phase = 'search';
      clearTimeout(request.timer);
      request.timer = setTimeout(
        () => this.cancel(new Error('Stockfish search timed out')),
        request.ms + 3000,
      );
      const { count, fen, ms, depth, root } = request;
      this.worker.postMessage('setoption name MultiPV value ' + count);
      this.worker.postMessage('position fen ' + fen);
      this.worker.postMessage(
        'go movetime ' +
          ms +
          ' depth ' +
          depth +
          (root ? ' searchmoves ' + root : ''),
      );
    }
    if (request.phase !== 'search') return;
    const match = line.match(PV);
    if (match && !/\b(?:upperbound|lowerbound)\b/.test(line)) {
      const [, depth, index, type, value, pv] = match;
      const mate = type === 'mate' ? Number(value) : null;
      request.lines.set(Number(index), {
        depth: Number(depth),
        mate,
        cp: mate === null ? Number(value) : Math.sign(mate) * 100000,
        pv: pv.trim().split(/\s+/),
      });
    }
    if (line.startsWith('bestmove ')) {
      clearTimeout(request.timer);
      this.pending = null;
      request.resolve(
        [...request.lines]
          .sort(([a], [b]) => a - b)
          .map(([, result]) => result),
      );
    }
  }
}
