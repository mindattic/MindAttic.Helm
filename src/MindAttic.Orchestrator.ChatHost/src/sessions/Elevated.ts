import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import net from "node:net";
import { PassThrough } from "node:stream";
import type { SpawnedProcess, SpawnOptions } from "@anthropic-ai/claude-agent-sdk";

/**
 * Runs an elevated chat's claude.exe (M.ORCH-T4886). Windows can't hand an elevated process's standard streams to an
 * unelevated parent, so ChatHost makes three named pipes and starts a small PowerShell relay through `Start-Process -Verb
 * RunAs`, which shows the UAC prompt. The relay connects back, reads the command, arguments, folder and environment from
 * the control pipe (never from its own command line, which other processes can read), starts claude.exe elevated, and copies
 * ChatHost's writes to its stdin and its stdout back. It reports the exit code on the control pipe, and kills the process
 * tree when told to or when ChatHost goes away.
 */
export function elevatedSpawn(options: SpawnOptions): SpawnedProcess {
  return new ElevatedProcess(options);
}

/** How long the relay has to connect: a person has to answer the UAC prompt first. */
const connectWait = 120_000;

/** `arg` quoted for a Windows command line as CommandLineToArgvW reads it back. */
export function quoteArg(arg: string): string {
  if (arg !== "" && !/[\s"]/.test(arg)) return arg;
  let quoted = '"';
  let slashes = 0;
  for (const ch of arg) {
    if (ch === "\\") {
      slashes++;
      continue;
    }
    quoted += ch === '"' ? "\\".repeat(slashes * 2 + 1) + '"' : "\\".repeat(slashes) + ch;
    slashes = 0;
  }
  return quoted + "\\".repeat(slashes * 2) + '"';
}

/** The relay, run elevated by Windows PowerShell 5.1 (.NET Framework, so no ArgumentList: the arguments come pre-quoted). */
export function relayScript(pipe: string): string {
  return `$ErrorActionPreference = 'Stop'
function Open-Pipe($suffix, $direction) {
  $name = '${pipe}-' + $suffix
  $p = New-Object IO.Pipes.NamedPipeClientStream('.', $name, $direction, [IO.Pipes.PipeOptions]::Asynchronous)
  $p.Connect(30000)
  return $p
}
$ctl = Open-Pipe 'ctl' ([IO.Pipes.PipeDirection]::InOut)
$in = Open-Pipe 'in' ([IO.Pipes.PipeDirection]::In)
$out = Open-Pipe 'out' ([IO.Pipes.PipeDirection]::Out)
$utf8 = New-Object Text.UTF8Encoding($false)
$reader = New-Object IO.StreamReader($ctl, $utf8)
$writer = New-Object IO.StreamWriter($ctl, $utf8)
$writer.AutoFlush = $true
$spec = $reader.ReadLine() | ConvertFrom-Json
$psi = New-Object Diagnostics.ProcessStartInfo($spec.command, $spec.arguments)
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.WorkingDirectory = $spec.cwd
$psi.EnvironmentVariables.Clear()
foreach ($v in $spec.env.PSObject.Properties) { $psi.EnvironmentVariables[$v.Name] = [string]$v.Value }
try { $proc = [Diagnostics.Process]::Start($psi) }
catch { $writer.WriteLine('error ' + $_.Exception.Message); exit 1 }
$copyOut = $proc.StandardOutput.BaseStream.CopyToAsync($out)
$copyErr = $proc.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
$stdin = $proc.StandardInput.BaseStream
$buf = New-Object byte[] 65536
$read = $in.ReadAsync($buf, 0, $buf.Length)
$line = $reader.ReadLineAsync()
while (-not $proc.HasExited) {
  if ($read -ne $null -and $read.IsCompleted) {
    $n = 0
    if (-not $read.IsFaulted) { $n = $read.Result }
    if ($n -le 0) { try { $proc.StandardInput.Close() } catch {}; $read = $null }
    else {
      # The child's stdin buffers: flush each read, or a message waits for the next.
      try { $stdin.Write($buf, 0, $n); $stdin.Flush(); $read = $in.ReadAsync($buf, 0, $buf.Length) } catch { $read = $null }
    }
  }
  if ($line.IsCompleted) {
    if ($line.IsFaulted -or $line.Result -eq $null -or $line.Result -eq 'kill') { & taskkill.exe /T /F /PID $proc.Id | Out-Null; break }
    $line = $reader.ReadLineAsync()
  }
  $waits = if ($read -ne $null) { [Threading.Tasks.Task[]]@($read, $line) } else { [Threading.Tasks.Task[]]@($line) }
  [void][Threading.Tasks.Task]::WaitAny($waits, 50)
}
$proc.WaitForExit()
try { [void]$copyOut.Wait(5000); $out.Flush() } catch {}
$out.Dispose()
try { $writer.WriteLine('exit ' + $proc.ExitCode) } catch {}
`;
}

/** The unelevated launcher's arguments: PowerShell starting the relay elevated, its script base64 so nothing needs quoting. */
export function launcherArgs(pipe: string): string[] {
  const encoded = Buffer.from(relayScript(pipe), "utf16le").toString("base64");
  const inner = ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", encoded].map((a) => `'${a}'`).join(",");
  return [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `Start-Process -FilePath powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList ${inner}`,
  ];
}

class ElevatedProcess extends EventEmitter implements SpawnedProcess {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  #killed = false;
  #exitCode: number | null = null;
  #exited = false;
  readonly #servers: net.Server[] = [];
  #ctl: net.Socket | undefined;
  #timer: NodeJS.Timeout | undefined;

  constructor(options: SpawnOptions) {
    super();
    const pipe = `mindattic-chat-elevated-${randomUUID()}`;
    let ctl: net.Socket | undefined;
    let input: net.Socket | undefined;
    let output: net.Socket | undefined;
    const ready = (): void => {
      if (ctl === undefined || input === undefined || output === undefined) return;
      clearTimeout(this.#timer);
      for (const server of this.#servers) server.close();
      this.#run(options, ctl, input, output);
    };
    const listen = (suffix: string, take: (socket: net.Socket) => void): void => {
      const server = net.createServer((socket) => {
        // The first connection is the relay's; the pipe takes no other.
        server.close();
        take(socket);
        ready();
      });
      server.on("error", (err) => {
        this.#fail(err);
      });
      server.listen(`\\\\.\\pipe\\${pipe}-${suffix}`);
      this.#servers.push(server);
    };
    listen("ctl", (s) => (ctl = s));
    listen("in", (s) => (input = s));
    listen("out", (s) => (output = s));
    this.#timer = setTimeout(() => {
      this.#fail(new Error("The elevated claude.exe didn't start: its relay never connected (was the UAC prompt answered?)."));
    }, connectWait);

    const launcher = spawn("powershell.exe", launcherArgs(pipe), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    let stderr = "";
    launcher.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    launcher.on("error", (err) => {
      this.#fail(err);
    });
    launcher.on("exit", (code) => {
      if (code !== 0)
        this.#fail(new Error(/cancel/i.test(stderr) ? "Elevation was cancelled." : `The elevated start failed: ${stderr.trim() || `exit ${String(code)}`}`));
    });
    options.signal.addEventListener("abort", () => this.kill("SIGTERM"), { once: true });
  }

  get killed(): boolean {
    return this.#killed;
  }

  get exitCode(): number | null {
    return this.#exitCode;
  }

  kill(_signal: NodeJS.Signals): boolean {
    if (this.#exited) return false;
    this.#killed = true;
    if (this.#ctl !== undefined && !this.#ctl.destroyed) this.#ctl.write("kill\n");
    else this.#finish(null);
    return true;
  }

  #run(options: SpawnOptions, ctl: net.Socket, input: net.Socket, output: net.Socket): void {
    this.#ctl = ctl;
    const env: Record<string, string> = {};
    for (const [name, value] of Object.entries(options.env)) if (value !== undefined) env[name] = value;
    ctl.write(
      JSON.stringify({ command: options.command, arguments: options.args.map(quoteArg).join(" "), cwd: options.cwd ?? process.cwd(), env }) + "\n",
    );
    if (this.#killed) ctl.write("kill\n");
    this.stdin.pipe(input);
    output.pipe(this.stdout);
    // A pipe has no half-close: the relay sees stdin end only when the handle goes.
    input.on("finish", () => input.destroy());
    input.on("error", () => undefined);
    output.on("error", () => undefined);
    let buffered = "";
    ctl.on("data", (chunk: Buffer) => {
      buffered += chunk.toString();
      let newline: number;
      while ((newline = buffered.indexOf("\n")) >= 0) {
        const line = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        if (line.startsWith("exit ")) this.#finish(Number.parseInt(line.slice(5), 10));
        else if (line.startsWith("error ")) this.#fail(new Error(`The elevated claude.exe didn't start: ${line.slice(6)}`));
      }
    });
    ctl.on("error", () => undefined);
    ctl.on("close", () => {
      this.#finish(null);
    });
  }

  #fail(err: Error): void {
    if (this.#exited) return;
    this.emit("error", err);
    this.#finish(1);
  }

  #finish(code: number | null): void {
    if (this.#exited) return;
    this.#exited = true;
    this.#exitCode = code ?? (this.#killed ? null : 0);
    clearTimeout(this.#timer);
    for (const server of this.#servers) server.close();
    this.stdout.end();
    this.emit("exit", this.#exitCode, this.#killed && code === null ? "SIGTERM" : null);
  }
}
