import type { MetricsSnapshot } from '@festatoon/shared';

const MAX_STORED_DURATIONS = 1000;

/**
 * Registro em memória de métricas operacionais (latência de geração, taxa de falha e rejeição).
 */
export class MetricsRegistry {
  private readonly startedAtMs: number;
  private readyJobs = 0;
  private failedJobs = 0;
  private rejectedJobs = 0;
  private readonly durationsMs: number[] = [];

  constructor(nowMs: number = Date.now()) {
    this.startedAtMs = nowMs;
  }

  recordJobReady(durationMs: number): void {
    this.readyJobs += 1;
    this.pushDuration(durationMs);
  }

  recordJobFailed(durationMs?: number): void {
    this.failedJobs += 1;
    if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
      this.pushDuration(durationMs);
    }
  }

  recordJobRejected(): void {
    this.rejectedJobs += 1;
  }

  getSnapshot(nowMs: number = Date.now()): MetricsSnapshot {
    const totalJobsProcessed = this.readyJobs + this.failedJobs + this.rejectedJobs;
    const uptimeSeconds = Math.max(0, Math.round(((nowMs - this.startedAtMs) / 1000) * 100) / 100);

    const failureRate = totalJobsProcessed > 0 ? this.failedJobs / totalJobsProcessed : 0;
    const rejectionRate = totalJobsProcessed > 0 ? this.rejectedJobs / totalJobsProcessed : 0;

    if (this.durationsMs.length === 0) {
      return {
        uptimeSeconds,
        totalJobsProcessed,
        readyJobs: this.readyJobs,
        failedJobs: this.failedJobs,
        rejectedJobs: this.rejectedJobs,
        failureRate,
        rejectionRate,
        generationDurationMs: {
          count: 0,
          avg: 0,
          min: 0,
          max: 0,
          p95: 0,
        },
      };
    }

    const sorted = [...this.durationsMs].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, val) => acc + val, 0);
    const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));

    return {
      uptimeSeconds,
      totalJobsProcessed,
      readyJobs: this.readyJobs,
      failedJobs: this.failedJobs,
      rejectedJobs: this.rejectedJobs,
      failureRate: Number(failureRate.toFixed(4)),
      rejectionRate: Number(rejectionRate.toFixed(4)),
      generationDurationMs: {
        count: sorted.length,
        avg: Math.round(sum / sorted.length),
        min: sorted[0] ?? 0,
        max: sorted[sorted.length - 1] ?? 0,
        p95: sorted[p95Index] ?? 0,
      },
    };
  }

  toPrometheusText(nowMs: number = Date.now()): string {
    const snapshot = this.getSnapshot(nowMs);
    return [
      '# HELP festatoon_uptime_seconds Tempo de atividade da API em segundos',
      '# TYPE festatoon_uptime_seconds gauge',
      `festatoon_uptime_seconds ${snapshot.uptimeSeconds}`,
      '# HELP festatoon_jobs_total Total de jobs processados por resultado',
      '# TYPE festatoon_jobs_total counter',
      `festatoon_jobs_total{status="ready"} ${snapshot.readyJobs}`,
      `festatoon_jobs_total{status="failed"} ${snapshot.failedJobs}`,
      `festatoon_jobs_total{status="rejected"} ${snapshot.rejectedJobs}`,
      '# HELP festatoon_job_failure_rate Taxa de falha de geracao (0..1)',
      '# TYPE festatoon_job_failure_rate gauge',
      `festatoon_job_failure_rate ${snapshot.failureRate}`,
      '# HELP festatoon_job_rejection_rate Taxa de rejeicao na moderacao (0..1)',
      '# TYPE festatoon_job_rejection_rate gauge',
      `festatoon_job_rejection_rate ${snapshot.rejectionRate}`,
      '# HELP festatoon_generation_duration_ms_avg Latencia media de geracao em ms',
      '# TYPE festatoon_generation_duration_ms_avg gauge',
      `festatoon_generation_duration_ms_avg ${snapshot.generationDurationMs.avg}`,
      '# HELP festatoon_generation_duration_ms_p95 Percentil 95 de latencia de geracao em ms',
      '# TYPE festatoon_generation_duration_ms_p95 gauge',
      `festatoon_generation_duration_ms_p95 ${snapshot.generationDurationMs.p95}`,
      '',
    ].join('\n');
  }

  private pushDuration(durationMs: number): void {
    const safeDuration = Math.max(0, Math.round(durationMs));
    this.durationsMs.push(safeDuration);
    if (this.durationsMs.length > MAX_STORED_DURATIONS) {
      this.durationsMs.shift();
    }
  }
}
