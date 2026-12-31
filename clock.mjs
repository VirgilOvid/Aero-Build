// Timers for the ride. Android slows a page's own timers while another app is on
// screen, so there DevicePlugin.java sends "aero:tick" events that run whatever
// is due. On the desktop these are plain timers.
const waiting = new Set();

function run(job) {
  if (!waiting.delete(job)) return;
  clearTimeout(job.timer);
  job.fn();
}

export function later(fn, ms) {
  const job = { fn, at: performance.now() + ms };
  job.timer = setTimeout(run, ms, job);
  waiting.add(job);
  return job;
}

export function cancel(job) {
  if (waiting.delete(job)) clearTimeout(job.timer);
}

export function tick() {
  for (const job of [...waiting]) if (job.at <= performance.now()) run(job);
}
if (typeof window !== "undefined") window.addEventListener("aero:tick", tick);
