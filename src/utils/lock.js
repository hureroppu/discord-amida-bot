/**
 * イベント単位の直列化ロック（ボタン連打・同時操作による競合防止）
 */
export class KeyedAsyncLock {
  constructor() {
    this.queues = new Map();
  }

  /**
   * 同一 key に対する非同期処理を直列実行する。
   * waitIfLocked === false の場合は、ロック取得中なら即座に null を返す（二重抽選防止用）。
   */
  async run(key, fn, { waitIfLocked = true } = {}) {
    const existing = this.queues.get(key);
    if (existing && !waitIfLocked) {
      return { acquired: false, result: undefined };
    }

    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });

    const tail = existing ? existing.then(() => current) : current;
    this.queues.set(key, tail);

    if (existing) {
      await existing;
    }

    try {
      const result = await fn();
      return { acquired: true, result };
    } finally {
      release();
      if (this.queues.get(key) === tail) {
        this.queues.delete(key);
      }
    }
  }

  isLocked(key) {
    return this.queues.has(key);
  }
}
