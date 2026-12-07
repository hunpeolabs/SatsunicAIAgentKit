// Fixed local verification entrypoint. Only trusted host-work-bridge requests
// stored in the protected Git control directory can select an operation.
import { executeHostWorkJob } from "./host-work-bridge.mjs";
const execute = process.argv[2] === "--execute";
const args = process.argv.slice(execute ? 3 : 2);
try {
  if (args.length !== 2) throw new Error("Invalid coordination job entrypoint");
  process.exitCode = await executeHostWorkJob(args[0], args[1], execute);
} catch {
  // Raw internal errors and environment values never reach the native chat.
  process.exitCode = 1;
}
