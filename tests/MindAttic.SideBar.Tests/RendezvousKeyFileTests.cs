using System.Security.Cryptography;
using System.Text;
using MindAttic.SideBar.Mesh.Transport;
using MindAttic.SideBar.Platform.Files;
using MindAttic.SideBar.Platform.Secrets;
using NUnit.Framework;

namespace MindAttic.SideBar.Tests;

/// <summary>M.ORCH-T5157: the rendezvous keeps its key DPAPI-sealed on Windows and as an owner-only PEM on Linux (or for a .pem
/// path anywhere), and loads whichever form the file holds.</summary>
public sealed class RendezvousKeyFileTests
{
    private string dir = "";

    [SetUp]
    public void SetUp() => dir = Directory.CreateTempSubdirectory("rendezvous-key-").FullName;

    [TearDown]
    public void TearDown() => Directory.Delete(dir, recursive: true);

    [TestCase("/mnt/x/rendezvous.key", false, true)]
    [TestCase("/mnt/x/rendezvous.key.dpapi", false, true)]
    [TestCase(@"C:\ProgramData\rendezvous.key.dpapi", true, false)]
    [TestCase(@"C:\ProgramData\rendezvous.PEM", true, true)]
    public void PemOffWindowsOrForAPemPath(string file, bool windows, bool pem) =>
        Assert.That(RendezvousKeyFile.UsesPem(file, windows), Is.EqualTo(pem));

    [Test]
    public void TellsAPemKeyFromASealedBlob()
    {
        Assert.That(RendezvousKeyFile.IsPem(Encoding.ASCII.GetBytes("\n-----BEGIN PRIVATE KEY-----\nAAAA\n")), Is.True);
        Assert.That(RendezvousKeyFile.IsPem(Encoding.ASCII.GetBytes("-----BEGIN CERTIFICATE-----\nAAAA\n")), Is.False);
        Assert.That(RendezvousKeyFile.IsPem([0x01, 0x00, 0x00, 0x00, 0xd0, 0x8c]), Is.False);
        Assert.That(RendezvousKeyFile.IsPem([]), Is.False);
    }

    [Test]
    public void APemKeyRoundTrips()
    {
        var file = Path.Combine(dir, "state", "rendezvous.key.pem");
        using var made = NodeKeys.Create();
        RendezvousKeyFile.Save(made, file, SecretScope.Machine);

        Assert.That(RendezvousKeyFile.IsPem(File.ReadAllBytes(file)), Is.True);
        using var loaded = RendezvousKeyFile.Load(file, SecretScope.Machine);
        Assert.That(loaded, Is.Not.Null);
        Assert.That(NodeKeys.NodeId(loaded!), Is.EqualTo(NodeKeys.NodeId(made)));
    }

    [Test]
    public void APemKeyIsOwnerOnlyOnUnix()
    {
        if (OperatingSystem.IsWindows()) { Assert.Ignore("Unix file modes"); return; }
        var file = Path.Combine(dir, "rendezvous.key");
        using var made = NodeKeys.Create();
        RendezvousKeyFile.Save(made, file, SecretScope.Machine);

        Assert.That(File.GetUnixFileMode(file), Is.EqualTo(UserOnlyFile.FileMode));
    }

    [Test]
    public void NoFileIsNoKey() =>
        Assert.That(RendezvousKeyFile.Load(Path.Combine(dir, "missing.pem"), SecretScope.Machine), Is.Null);
}
