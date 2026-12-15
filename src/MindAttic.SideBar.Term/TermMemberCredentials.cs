using System.ComponentModel;
using System.Runtime.InteropServices;

namespace MindAttic.SideBar.Term;

/// <summary>
/// The passwords of members' own Windows accounts on the host (hub phase 2b, M.ORCH-T1667), which starting a TermHost under one
/// needs. Never plain text on disk, never in a log, an audit record, a snapshot or an exception message: the real store is Windows
/// Credential Manager (<see cref="CredentialManagerMemberCredentials"/>), sealed with the host user's DPAPI; tests use a fake.
/// </summary>
public interface IMemberCredentials
{
    /// <summary>Whether a password is stored for <paramref name="account"/>.</summary>
    bool Has(string account);

    /// <summary>Stores <paramref name="password"/> for <paramref name="account"/>, replacing any before it. Throws
    /// <see cref="InvalidOperationException"/> (whose message never holds the password) when it can't.</summary>
    void Save(string account, ReadOnlySpan<char> password);

    /// <summary>Forgets <paramref name="account"/>'s password; false when there was none.</summary>
    bool Forget(string account);

    /// <summary>Hands <paramref name="account"/>'s password to <paramref name="use"/> as a zero-terminated UTF-16 buffer in native
    /// memory, valid only during the call, then zeroes and frees it. Throws <see cref="KeyNotFoundException"/> when none is stored.</summary>
    T Use<T>(string account, Func<IntPtr, T> use);
}

/// <summary>
/// <see cref="IMemberCredentials"/> in Windows Credential Manager: one generic credential per account, target
/// <c>MindAttic.Orchestrator/hub-member:&lt;account&gt;</c>, the engine's name for good (M.ORCH-T4968; every one an interim SideBar
/// build moved to <see cref="SideBarTargetPrefix"/>, M.ORCH-T4940, is moved back the first time any is looked for), persisted for this Windows user on this machine (Credential Manager
/// encrypts it with the user's DPAPI key, so it can't be read by another user or copied to another machine). Every buffer that held
/// a password is zeroed before it's freed.
/// </summary>
public sealed class CredentialManagerMemberCredentials : IMemberCredentials
{
    /// <summary>The one shared instance.</summary>
    public static readonly CredentialManagerMemberCredentials Instance = new();

    /// <summary>The credential's target name prefix.</summary>
    public const string TargetPrefix = Platform.SideBarNames.Engine + "/hub-member:";

    /// <summary>The prefix SideBar's interim builds stored credentials under (M.ORCH-T4940), read once and moved back to
    /// <see cref="TargetPrefix"/>, where the live engine looks.</summary>
    public const string SideBarTargetPrefix = Platform.SideBarNames.Product + "/hub-member:";

    private const string CredentialComment = Platform.SideBarNames.Engine + ": starts this member's CLIs under their own Windows account (hub phase 2b)";

    /// <summary>The longest password accepted (Credential Manager's blob limit is 2560 bytes; UTF-16 halves it).</summary>
    public const int MaxPasswordChars = 1024;

    private const int CRED_TYPE_GENERIC = 1;
    private const int CRED_PERSIST_LOCAL_MACHINE = 2;
    private const int ERROR_NOT_FOUND = 1168;

    /// <summary>The target an account's credential is stored under.</summary>
    public static string TargetOf(string account) => TargetPrefix + account.Trim().ToLowerInvariant();

    private static string SideBarTargetOf(string account) => SideBarTargetPrefix + account.Trim().ToLowerInvariant();

    // Set once this process has moved every SideBar-named credential back (MoveBackAll).
    private static int movedBack;

    /// <inheritdoc/>
    public bool Has(string account)
    {
        // Credential Manager is Windows' own; hub members are Windows accounts (M.ORCH-T4646).
        if (!OperatingSystem.IsWindows()) return false;
        MoveBackAll();
        if (!CredReadW(TargetOf(account), CRED_TYPE_GENERIC, 0, out var credential)) return false;
        Wipe(credential);
        CredFree(credential);
        return true;
    }

    /// <inheritdoc/>
    public void Save(string account, ReadOnlySpan<char> password)
    {
        if (!OperatingSystem.IsWindows()) throw new InvalidOperationException("Credential Manager exists only on Windows.");
        if (password.IsEmpty) throw new InvalidOperationException("An empty password isn't stored.");
        if (password.Length > MaxPasswordChars) throw new InvalidOperationException($"A password is at most {MaxPasswordChars} characters here.");
        var bytes = password.Length * 2;
        var blob = Marshal.AllocHGlobal(bytes);
        try
        {
            // Char by char, never through a managed copy of the password that would linger until collected.
            for (var i = 0; i < password.Length; i++) Marshal.WriteInt16(blob, i * 2, (short)password[i]);
            var credential = new CREDENTIAL
            {
                Type = CRED_TYPE_GENERIC,
                TargetName = TargetOf(account),
                Comment = CredentialComment,
                CredentialBlobSize = bytes,
                CredentialBlob = blob,
                Persist = CRED_PERSIST_LOCAL_MACHINE,
                UserName = account.Trim(),
            };
            if (!CredWriteW(ref credential, 0))
                throw new InvalidOperationException($"Credential Manager refused it: {new Win32Exception(Marshal.GetLastWin32Error()).Message}");
            CredDeleteW(SideBarTargetOf(account), CRED_TYPE_GENERIC, 0);
        }
        finally
        {
            Zero(blob, bytes);
            Marshal.FreeHGlobal(blob);
        }
    }

    /// <inheritdoc/>
    public bool Forget(string account)
    {
        if (!OperatingSystem.IsWindows()) return false;
        var sidebar = CredDeleteW(SideBarTargetOf(account), CRED_TYPE_GENERIC, 0);
        if (CredDeleteW(TargetOf(account), CRED_TYPE_GENERIC, 0) || sidebar) return true;
        var error = Marshal.GetLastWin32Error();
        return error == ERROR_NOT_FOUND ? false : throw new InvalidOperationException($"Credential Manager refused it: {new Win32Exception(error).Message}");
    }

    /// <inheritdoc/>
    public T Use<T>(string account, Func<IntPtr, T> use)
    {
        if (!OperatingSystem.IsWindows()) throw new KeyNotFoundException($"No password is stored for {account.Trim()}: Credential Manager exists only on Windows.");
        MoveBackAll();
        if (!CredReadW(TargetOf(account), CRED_TYPE_GENERIC, 0, out var credential))
            throw new KeyNotFoundException($"No password is stored for {account.Trim()}.");
        IntPtr copy = IntPtr.Zero;
        var size = 0;
        try
        {
            var read = Marshal.PtrToStructure<CREDENTIAL>(credential);
            size = read.CredentialBlobSize + 2;
            copy = Marshal.AllocHGlobal(size);
            Zero(copy, size);
            // Native to native, byte by byte: no managed copy of the password.
            for (var i = 0; i < read.CredentialBlobSize; i++) Marshal.WriteByte(copy, i, Marshal.ReadByte(read.CredentialBlob, i));
        }
        finally
        {
            Wipe(credential);
            CredFree(credential);
        }
        try { return use(copy); }
        finally
        {
            Zero(copy, size);
            Marshal.FreeHGlobal(copy);
        }
    }

    /// <summary>Moves every credential under <see cref="SideBarTargetPrefix"/> back to <see cref="TargetPrefix"/>, once a process
    /// (M.ORCH-T4968): each is written under the engine's target, unless the engine already has one there (it is the live one and
    /// stays), then the SideBar one is deleted. Native to native, as <see cref="Use{T}"/> reads. One whose move fails stays for the
    /// next process to try.</summary>
    private static void MoveBackAll()
    {
        if (Interlocked.Exchange(ref movedBack, 1) == 1) return;
        if (!CredEnumerateW(SideBarTargetPrefix + "*", 0, out var count, out var list)) return;
        try
        {
            for (var i = 0; i < count; i++)
            {
                var entry = Marshal.ReadIntPtr(list, i * IntPtr.Size);
                var read = Marshal.PtrToStructure<CREDENTIAL>(entry);
                if (read.Type != CRED_TYPE_GENERIC || !read.TargetName.StartsWith(SideBarTargetPrefix, StringComparison.OrdinalIgnoreCase)) continue;
                var account = read.TargetName[SideBarTargetPrefix.Length..];
                var target = TargetPrefix + account;
                bool there;
                if (CredReadW(target, CRED_TYPE_GENERIC, 0, out var current))
                {
                    Wipe(current);
                    CredFree(current);
                    there = true;
                }
                else
                {
                    var credential = new CREDENTIAL
                    {
                        Type = CRED_TYPE_GENERIC,
                        TargetName = target,
                        Comment = CredentialComment,
                        CredentialBlobSize = read.CredentialBlobSize,
                        CredentialBlob = read.CredentialBlob,
                        Persist = CRED_PERSIST_LOCAL_MACHINE,
                        UserName = read.UserName ?? account,
                    };
                    there = CredWriteW(ref credential, 0);
                }
                Wipe(entry);
                if (there) CredDeleteW(read.TargetName, CRED_TYPE_GENERIC, 0);
            }
        }
        finally
        {
            CredFree(list);
        }
    }

    /// <summary>Zeroes the blob Credential Manager handed back before it's freed (best effort).</summary>
    private static void Wipe(IntPtr credential)
    {
        try
        {
            var read = Marshal.PtrToStructure<CREDENTIAL>(credential);
            if (read.CredentialBlob != IntPtr.Zero && read.CredentialBlobSize > 0) Zero(read.CredentialBlob, read.CredentialBlobSize);
        }
        catch (Exception ex) when (ex is AccessViolationException or ArgumentException) { }
    }

    private static void Zero(IntPtr buffer, int bytes)
    {
        for (var i = 0; i < bytes; i++) Marshal.WriteByte(buffer, i, 0);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct CREDENTIAL
    {
        public int Flags;
        public int Type;
        public string TargetName;
        public string? Comment;
        public int LastWrittenLow;
        public int LastWrittenHigh;
        public int CredentialBlobSize;
        public IntPtr CredentialBlob;
        public int Persist;
        public int AttributeCount;
        public IntPtr Attributes;
        public string? TargetAlias;
        public string? UserName;
    }

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredWriteW(ref CREDENTIAL credential, int flags);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredReadW(string target, int type, int flags, out IntPtr credential);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredDeleteW(string target, int type, int flags);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CredEnumerateW(string? filter, int flags, out int count, out IntPtr credentials);

    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr buffer);
}
