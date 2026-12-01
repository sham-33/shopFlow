// A tiny worker for the WorkerPool tests: doubles a number, in its own thread.
import { threadId } from 'node:worker_threads';

export default function double(n) {
  return { doubled: n * 2, threadId };
}
