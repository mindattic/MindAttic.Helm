using System.Security.Cryptography;
using System.Text;
using MindAttic.SideBar.Platform.Files;
using MindAttic.SideBar.Platform.Secrets;

namespace MindAttic.SideBar.Mesh.Transport;

/// <summary>
/// The rendezvous's own key file (M.ORCH-T5157). On Windows it is sealed with DPAPI like any node key (<see cref="NodeKeys"/>).
/// On Linux, a server with no keyring and an unprivileged service account, it is a PKCS#8 PEM with mode 0600, owned by the
/// account that ran keygen (the service's), or handed to the service by systemd's LoadCredential. A <c>.pem</c> key path picks
/// the PEM form on Windows too.
/// </summary>
public static class RendezvousKeyFile
{
    private const string PemLabel = "PRIVATE KEY";

    /// <summary>Whether a key at <paramref name="file"/> is kept as PEM rather than DPAPI-sealed.</summary>
    public static bool UsesPem(string file, bool windows) =>
        !windows || file.EndsWith(".pem", StringComparison.OrdinalIgnoreCase);

    /// <summary>Whether <paramref name="bytes"/> are a PEM private key rather than a sealed blob.</summary>
    public static bool IsPem(ReadOnlySpan<byte> bytes) =>
        Encoding.ASCII.GetString(bytes[..Math.Min(bytes.Length, 64)]).TrimStart().StartsWith($"-----BEGIN {PemLabel}-----", StringComparison.Ordinal);

    /// <summary>Writes <paramref name="key"/> to <paramref name="file"/> in the form <see cref="UsesPem"/> picks for this OS.</summary>
    public static void Save(ECDsa key, string file, SecretScope scope)
    {
        if (!UsesPem(file, OperatingSystem.IsWindows())) { NodeKeys.Save(key, file, scope); return; }
        UserOnlyFile.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file))!);
        var pkcs8 = key.ExportPkcs8PrivateKey();
        var pem = PemEncoding.Write(PemLabel, pkcs8);
        var bytes = Encoding.ASCII.GetBytes(pem);
        try { UserOnlyFile.WriteAllBytes(file, bytes); }
        finally
        {
            CryptographicOperations.ZeroMemory(pkcs8);
            CryptographicOperations.ZeroMemory(bytes);
            Array.Clear(pem);
        }
    }

    /// <summary>The key in <paramref name="file"/>, PEM or DPAPI-sealed, whichever it holds; null when there is no file.</summary>
    public static ECDsa? Load(string file, SecretScope scope)
    {
        if (!File.Exists(file)) return null;
        var bytes = File.ReadAllBytes(file);
        try
        {
            if (!IsPem(bytes)) return NodeKeys.Load(file, scope);
            var key = ECDsa.Create();
            key.ImportFromPem(Encoding.ASCII.GetString(bytes));
            return key;
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
}
