/**
 * container-shell: run Pi's bash tool inside a SWE-bench task container.
 *
 * Set STUDY_CONTAINER to a running container id or name. The bash tool (and
 * user `!` commands) then run as
 *   docker exec -w <cwd> <container> setsid -w bash -lc '<activation> ... <command>'
 * read, edit, write, grep, find and ls stay on the host. This works because the
 * runner mounts the host copy of the repository at the same absolute path inside
 * the container, so <cwd> and every file path mean the same file on both sides.
 * With STUDY_CONTAINER unset the extension registers nothing.
 *
 * Env: DOCKER_BIN (default "docker"), STUDY_ACTIVATE (default SWE-bench conda line).
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { type BashOperations, createBashToolDefinition } from "@earendil-works/pi-coding-agent";

const DEFAULT_ACTIVATE = "source /opt/miniconda3/bin/activate && conda activate testbed";
const CLEANUP_TIMEOUT_MS = 5_000;

function run(bin: string, args: string[], timeoutMs?: number): Promise<number | null> {
	return new Promise((resolve) => {
		let settled = false;
		const done = (code: number | null) => {
			if (settled) return;
			settled = true;
			if (timer) clearTimeout(timer);
			resolve(code);
		};
		const child = spawn(bin, args, { stdio: "ignore" });
		const timer =
			timeoutMs && timeoutMs > 0
				? setTimeout(() => {
						try {
							child.kill("SIGKILL");
						} catch {
							// Best-effort local cleanup timeout.
						}
						done(null);
					}, timeoutMs)
				: undefined;
		child.on("error", () => done(null));
		child.on("close", (code) => done(code));
	});
}

function containerOps(container: string, dockerBin: string, activate: string): BashOperations {
	return {
		exec: (command, cwd, { onData, signal, timeout }) =>
			new Promise((resolve, reject) => {
				if (signal?.aborted) return reject(new Error("aborted"));
				// The shell writes its own pid to a file. setsid makes that pid the process
				// group id, so a timeout or abort can kill every child inside the container.
				// Killing the local docker CLI alone would leave the command running there.
				const pidFile = `/tmp/pi-exec-${randomUUID()}.pid`;
				const script = `echo $$ > ${pidFile}\n${activate} || exit 97\n${command}`;
				// No -e flags: host environment variables (API keys, PI_*) never enter the container.
				const child = spawn(dockerBin, ["exec", "-w", cwd, container, "setsid", "-w", "bash", "-lc", script], {
					stdio: ["ignore", "pipe", "pipe"],
				});
				let reason: "timeout" | "aborted" | undefined;
				const killInside = async (why: "timeout" | "aborted") => {
					if (reason) return;
					reason = why;
					try {
						await run(
							dockerBin,
							[
								"exec",
								container,
								// bash, not sh: dash's kill rejects "--" and leaves the group running.
								"bash",
								"-c",
								`kill -KILL -- -$(cat ${pidFile}) 2>/dev/null; rm -f ${pidFile}`,
							],
							CLEANUP_TIMEOUT_MS,
						);
					} finally {
						child.kill("SIGKILL");
					}
				};
				const timer =
					timeout && timeout > 0 ? setTimeout(() => void killInside("timeout"), timeout * 1000) : undefined;
				const onAbort = () => void killInside("aborted");
				signal?.addEventListener("abort", onAbort, { once: true });
				child.stdout.on("data", onData);
				child.stderr.on("data", onData);
				child.on("error", (err) => {
					if (timer) clearTimeout(timer);
					signal?.removeEventListener("abort", onAbort);
					reject(err);
				});
				child.on("close", (code) => {
					if (timer) clearTimeout(timer);
					signal?.removeEventListener("abort", onAbort);
					// Pi's bash tool turns "timeout:<secs>" and "aborted" into its standard messages.
					if (reason === "timeout") return reject(new Error(`timeout:${timeout}`));
					if (reason === "aborted") return reject(new Error("aborted"));
					// Best-effort cleanup; the file is tiny and lives only in the task container.
					void run(dockerBin, ["exec", container, "rm", "-f", pidFile]);
					resolve({ exitCode: code });
				});
			}),
	};
}

export default function (pi: ExtensionAPI) {
	const container = process.env.STUDY_CONTAINER?.trim();
	if (!container) return;
	const dockerBin = process.env.DOCKER_BIN?.trim() || "docker";
	const activate = process.env.STUDY_ACTIVATE?.trim() || DEFAULT_ACTIVATE;
	const operations = containerOps(container, dockerBin, activate);

	// Registering under the built-in name replaces Pi's bash tool. The definition
	// factory keeps the built-in prompt text, output truncation and renderer.
	pi.registerTool(createBashToolDefinition(process.cwd(), { operations, exposeSessionEnvironment: false }));

	// User `!` commands would otherwise run on the host.
	pi.on("user_bash", () => ({ operations }));
}
