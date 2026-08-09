const fs = require("fs");
const { parentPort, workerData } = require("worker_threads");

const { src, dst } = workerData;
try {
  fs.copyFileSync(src, dst);
  parentPort.postMessage({ ok: true });
} catch (err) {
  parentPort.postMessage({ ok: false, error: err.message });
}
