/**
 * BullMQ-backed job queue.
 *
 * Active when REDIS_URL is set; the PG polling queue (job-queue.ts) takes
 * over automatically when Redis is unavailable.
 *
 * Advantages over the PG polling queue:
 *  - Push-based: jobs start within milliseconds, not up to 5 s
 *  - Built-in retry with exponential back-off
 *  - Job priorities, delayed jobs, rate-limited queues
 *  - No extra DB connections consumed by polling
 */

import { Queue, Worker, type Job, type ConnectionOptions } from "bullmq";
import { getRedis } from "./redis";
import { executeOrchestration } from "./orchestration-runner";

const QUEUE_NAME = "zyphos:jobs";

let _queue: Queue | null = null;

function connection(): ConnectionOptions {
  const redis = getRedis()!;
  return redis as unknown as ConnectionOptions;
}

export function getBullQueue(): Queue | null {
  if (!getRedis()) return null;
  if (!_queue) {
    _queue = new Queue(QUEUE_NAME, {
      connection: connection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return _queue;
}

/**
 * Enqueue a job via BullMQ.
 * Returns the BullMQ job ID as a string.
 */
export async function enqueueBullJob(
  type: string,
  payload: Record<string, any>,
  opts: { priority?: number; delay?: number } = {}
): Promise<string> {
  const q = getBullQueue();
  if (!q) throw new Error("BullMQ not available (REDIS_URL not set)");
  const job = await q.add(type, payload, {
    priority: opts.priority,
    delay: opts.delay,
  });
  return job.id!;
}

/**
 * Start the BullMQ worker.
 * No-ops silently if REDIS_URL is not configured.
 */
export function startBullWorker(): void {
  if (!getRedis()) {
    console.log("[bull] REDIS_URL not set — PG polling queue active");
    return;
  }

  const worker = new Worker(
    QUEUE_NAME,
    async (job: Job) => {
      const { type } = job.data as { type: string };

      if (type === "orchestration") {
        const { workflowId, triggeredBy } = job.data;
        return await executeOrchestration(workflowId, triggeredBy ?? "system");
      }

      throw new Error(`Unknown job type: ${type}`);
    },
    {
      connection: connection(),
      concurrency: 5,
    }
  );

  worker.on("completed", (job) =>
    console.log(`[bull] Job ${job.id} (${job.data?.type}) completed`)
  );
  worker.on("failed", (job, err) =>
    console.error(`[bull] Job ${job?.id} failed: ${err.message}`)
  );
  worker.on("error", (err) =>
    console.error("[bull] Worker error:", err.message)
  );

  console.log("[bull] BullMQ worker started (Redis-backed, concurrency=5)");
}
