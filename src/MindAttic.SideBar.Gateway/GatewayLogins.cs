using System.Text.Json.Serialization;
using MindAttic.SideBar.Billing;
using MindAttic.SideBar.Sessions;

namespace MindAttic.SideBar.Gateway;

internal sealed record SignInRequest([property: JsonPropertyName("login")] string? Login);

/// <summary>
/// <c>POST /logins/sign-in</c> <c>{ login }</c> (M.ORCH-T4991): another mesh machine's Sign in or Add login for a login on this one.
/// A mesh peer's token, or the owner's own interact token, opens that login's browser sign-in here, as this machine's own dashboard
/// does: <c>orchestrator login &lt;email&gt;</c> for the global login, <c>orchestrator login --account &lt;email&gt;</c> for a per-CLI
/// one. The person signs in in the browser on this machine, so no credential or token ever leaves it; the caller only learns that
/// the sign-in opened (202), and sees it signed in once the mesh reads this machine's logins again. One sign-in runs at a time (409
/// while another does); never the API key (400). Audited by who and which login, never anything the sign-in printed.
/// </summary>
internal static partial class GatewayApp
{
    private static int signingIn;

    /// <summary>How long a browser sign-in opened for a peer may take before it is given up.</summary>
    private static readonly TimeSpan SignInTimeout = TimeSpan.FromMinutes(10);

    private static void MapLogins(WebApplication app, GatewayServices g)
    {
        app.MapPost("/logins/sign-in", (SignInRequest? request, HttpContext http) =>
        {
            try
            {
                if (Authenticate(http, g) is not { } who)
                {
                    AuditRefusal(g, "", RemoteOf(http), TokenRefusal(http));
                    return Results.Unauthorized();
                }
                var peer = PeerOf(who);
                var from = RemoteOf(http);
                var by = peer is null ? "" : $"peer {peer}: ";
                if (peer is null && !IsOwner(g, who.Subject)) return Results.NotFound();
                if (!GatewayScopes.CanInteract(who.Scope))
                    return Results.Json(new TicketsResponse(1, "Signing a login in needs an interact token."), statusCode: StatusCodes.Status403Forbidden);
                var login = AccountDirs.Normalize(request?.Login ?? "");
                if (login is null || login.Length > 256) return Results.BadRequest();
                if (ApiKeyPerson.Is(login)) return Results.Json(new TicketsResponse(1, "The API key isn't a login."), statusCode: StatusCodes.Status400BadRequest);
                if (Interlocked.Exchange(ref signingIn, 1) == 1)
                    return Results.Json(new TicketsResponse(1, "Another sign-in is open on this machine: finish it there first."), statusCode: StatusCodes.Status409Conflict);
                var global = string.Equals(AccountDirs.Normalize(LoginLook.GlobalEmail(new AccountDirs())), login, StringComparison.Ordinal);
                g.Log.Write($"sign-in of {login} for {who.Subject} {by}from {from}");
                g.Audit.Write(Record(g, "sign-in", who.Subject, "", GatewayScopes.Interact, from, detail: $"{by}{login}: opened"));
                _ = Task.Run(async () =>
                {
                    try
                    {
                        var (code, _) = await TicketsRunner.RunSignInAsync(login, global, SignInTimeout, CancellationToken.None).ConfigureAwait(false);
                        g.Log.Write($"sign-in of {login} {by}ended with exit code {code}");
                    }
                    catch (Exception ex) { g.Log.Error(ex, $"signing {login} in failed; contained"); }
                    finally { Volatile.Write(ref signingIn, 0); }
                });
                return Results.Json(new TicketsResponse(0, $"Opened {login}'s sign-in in the browser on this machine: sign in there."), statusCode: StatusCodes.Status202Accepted);
            }
            catch (Exception ex)
            {
                g.Log.Error(ex, "opening a sign-in failed; contained");
                return Results.StatusCode(StatusCodes.Status500InternalServerError);
            }
        });
    }
}
