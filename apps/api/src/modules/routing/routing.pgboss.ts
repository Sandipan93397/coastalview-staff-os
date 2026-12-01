import { PgBoss } from "pg-boss";
import { config } from "../../config/env.js";

/**
 * Idempotent dispatcher wrapper backed by pg-boss when Postgres is enabled,
 * with an in-process idempotent fallback for LocalJsonDb / Vitest fake-timer tests.
 */
class RoutingDispatcher {
  private boss: PgBoss | null = null;
  private started = false;
  private dispatchedKeys = new Set<string>();
  private sweepTimer: NodeJS.Timeout | null = null;
  private onSweepCallback: ((nowMs: number) => Promise<void> | void) | null = null;

  public async start(onSweep: (nowMs: number) => Promise<void> | void): Promise<void> {
    this.onSweepCallback = onSweep;
    if (this.started) return;
    this.started = true;

    if (process.env.ENABLE_PGBOSS === "true" && process.env.NODE_ENV !== "test") {
      try {
        const boss = new PgBoss(config.DATABASE_URL);
        await boss.start();
        await boss.createQueue("routing-sweep");
        await boss.work("routing-sweep", async () => {
          if (this.onSweepCallback) {
            await this.onSweepCallback(Date.now());
          }
        });
        await boss.schedule("routing-sweep", "* * * * *", {}, { tz: "Asia/Kolkata" });
        this.boss = boss;
        console.log("[Routing] pg-boss dispatcher started.");
      } catch (err) {
        console.warn("[Routing] pg-boss unavailable, using in-process sweeper:", (err as Error).message);
      }
    }

    // Short 5s in-process sweeper (works cleanly with Vitest fake timers too)
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = setInterval(() => {
      if (this.onSweepCallback) {
        Promise.resolve(this.onSweepCallback(Date.now())).catch(err => {
          console.error("[Routing] Sweeper error:", err);
        });
      }
    }, 5000);
    if (this.sweepTimer.unref) this.sweepTimer.unref();
  }

  public async stop(): Promise<void> {
    this.started = false;
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.boss) {
      await this.boss.stop().catch(() => {});
      this.boss = null;
    }
    this.dispatchedKeys.clear();
  }

  /**
   * Ensures a given (jobId, step) is dispatched at most once per process/restart.
   */
  public markStepDispatched(jobId: string, step: number): boolean {
    const key = `dispatch:${jobId}:step:${step}`;
    if (this.dispatchedKeys.has(key)) {
      return false;
    }
    this.dispatchedKeys.add(key);
    return true;
  }

  public clearStateForTests(): void {
    this.dispatchedKeys.clear();
  }
}

export const routingDispatcher = new RoutingDispatcher();
