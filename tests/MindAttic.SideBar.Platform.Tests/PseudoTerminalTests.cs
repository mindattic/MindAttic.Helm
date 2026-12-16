using System.Runtime.Versioning;
using System.Text;
using MindAttic.SideBar.Platform.Pty;
using NUnit.Framework;

namespace MindAttic.SideBar.Platform.Tests;

/// <summary>M.ORCH-T4640: the Windows pseudoterminal runs cmd.exe, takes typed input and gives its output back.</summary>
[Platform("Win")]
[SupportedOSPlatform("windows")]
public class PseudoTerminalTests
{
    private static readonly TimeSpan Wait = TimeSpan.FromSeconds(60);

    [Test]
    public void Typed_echo_comes_back()
    {
        PseudoTerminals.RegisterDefaults();
        var marker = "pty-" + Guid.NewGuid().ToString("N")[..8];
        var lines = new List<string>();
        using var pty = PseudoTerminals.Start(new PtyStartInfo { CommandLine = "cmd.exe /q /k", Columns = 120, Rows = 30, Log = lines.Add });
        Assert.That(pty.ProcessId, Is.GreaterThan(0));

        var seen = new StringBuilder();
        var started = new ManualResetEventSlim();
        var found = new ManualResetEventSlim();
        var reader = Task.Run(() =>
        {
            var buffer = new byte[4096];
            try
            {
                int n;
                while ((n = pty.Output.Read(buffer, 0, buffer.Length)) > 0)
                {
                    started.Set();
                    lock (seen) seen.Append(Encoding.UTF8.GetString(buffer, 0, n));
                    // The typed line carries a caret cmd strips, so only the command's output (not the echoed line or the
                    // window title naming the command) holds the marker as written.
                    lock (seen) if (Occurrences(seen.ToString(), marker) >= 1) found.Set();
                }
            }
            catch (IOException) { } // the pipe closes with the pseudoconsole
        });

        Assert.That(started.Wait(Wait), Is.True, "the pseudoconsole never wrote");
        var typed = Encoding.UTF8.GetBytes($"echo pty^-{marker[4..]}\r");
        pty.Input.Write(typed);
        pty.Input.Flush();

        Assert.That(found.Wait(Wait), Is.True, () => { lock (seen) return "no echo of the marker; output so far: " + seen; });
        Assert.That(pty.Resize(100, 40), Is.True);

        pty.Input.Write(Encoding.UTF8.GetBytes("exit\r"));
        pty.Input.Flush();
        Assert.That(pty.WaitForExit(), Is.EqualTo(0));
        pty.Close();
        Assert.That(pty.Resize(80, 25), Is.False, "no resize after close");
        pty.KillTree();
        pty.KillTree(); // safe twice
        reader.Wait(Wait);
    }

    private static int Occurrences(string text, string value)
    {
        var count = 0;
        for (var i = text.IndexOf(value, StringComparison.Ordinal); i >= 0; i = text.IndexOf(value, i + value.Length, StringComparison.Ordinal)) count++;
        return count;
    }
}
