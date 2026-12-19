// Minimal in-process metrics exposed in Prometheus text format at /metrics.
export const metrics = { requests: 0, errors5xx: 0, errors4xx: 0, latencyMsTotal: 0, byRoute: new Map<string, number>(), jobs: { done: 0, failed: 0 }, startedAt: Date.now() };

export function render() {
  const lines = [
    `# TYPE http_requests_total counter`, `http_requests_total ${metrics.requests}`,
    `http_errors_total{class="5xx"} ${metrics.errors5xx}`, `http_errors_total{class="4xx"} ${metrics.errors4xx}`,
    `http_request_duration_ms_avg ${metrics.requests ? (metrics.latencyMsTotal / metrics.requests).toFixed(2) : 0}`,
    `jobs_total{status="done"} ${metrics.jobs.done}`, `jobs_total{status="failed"} ${metrics.jobs.failed}`,
    `process_uptime_seconds ${Math.round((Date.now() - metrics.startedAt) / 1000)}`,
    ...[...metrics.byRoute].map(([r, n]) => `http_requests_by_route{route="${r}"} ${n}`),
  ];
  return lines.join('\n') + '\n';
}
