<#
.SYNOPSIS
  Fails when engine source opens a SQLite file outside the few places allowed to (M.ORCH-T5107, docs/SERVICES.md section 1b).

.DESCRIPTION
  With SQL Server configured it is the engine's only store (M.ORCH-T5037): nothing opens data/orchestrator.db,
  data/orchestrator.local.db or MindAttic.Log.db but the owner-run orchestrator db back and db migrate, db status (only while
  an unretired file exists), the one-time retire moves (OrchestratorMigration.RetireFiles, OrchestratorLog.MoveFileToServer)
  and the fallback that keeps everything in SQLite when no SQL Server is configured. This scans the C# and TypeScript under
  src\ for every way to open one (a new SqliteConnection, a SqliteConnectionStringBuilder, MindAttic.Log's SQLite migrator,
  OrchestratorMigration.ToSqlite, node:sqlite, better-sqlite3, sqlite3) and fails when one sits outside the files below,
  and when a project other than Core references Microsoft.Data.Sqlite. run.ps1 runs it before it builds.

.PARAMETER Repo
  The checkout to scan; this script's repo by default.
#>
param([string]$Repo = (Split-Path -Parent $PSScriptRoot))

$ErrorActionPreference = 'Stop'
$src = Join-Path $Repo 'src'

# Files that may open a SQLite file, relative to src\, each for one of the reasons above.
$allowed = @(
    'MindAttic.SideBar.Core\Settings\OrchestratorDb.cs'        # the file store: the no-SQL-Server fallback, and the file db back, migrate, status and RetireFiles use
    'MindAttic.SideBar.Core\OrchestratorLog.cs'                # the log's no-SQL-Server fallback and MoveFileToServer's retire move
    'MindAttic.SideBar.Cli\HealthWeekCommand.cs'               # health --week from the fallback log file when no SQL Server is configured
    'MindAttic.SideBar.Cli\DbCommands.cs'                      # orchestrator db back (ToSqlite), owner-run
    'MindAttic.SideBar.Cli\DbCutoverCommand.cs'                # the cutover's rollback copies the server back into the file, as db back does
)
# The one project that may reference Microsoft.Data.Sqlite.
$sqliteProject = 'MindAttic.SideBar.Core'

$patterns = @(
    'new\s+SqliteConnection\s*\(',
    'new\s+SqliteConnectionStringBuilder\b',
    'MigrateFromSqlite\w*\s*\(',
    'OrchestratorMigration\.ToSqlite\s*\(',
    '(from\s+|require\s*\(\s*|import\s*\(\s*)["''](node:sqlite|better-sqlite3|sqlite3)["'']'
)

$bad = @()
$extensions = @('.cs', '.ts', '.tsx', '.mts', '.mjs', '.csproj')
Get-ChildItem -LiteralPath $src -Recurse -File |
    Where-Object { $extensions -contains $_.Extension } |
    Where-Object { $_.FullName -notmatch '\\(bin|obj|node_modules|dist|out|artifacts)\\' -and $_.FullName -notmatch '\\[^\\]*Tests?[^\\]*\\' } |
    ForEach-Object {
        $relative = $_.FullName.Substring($src.Length + 1)
        $project = $relative.Split('\')[0]
        if ($_.Extension -eq '.csproj') {
            if ($project -ne $sqliteProject) {
                Select-String -LiteralPath $_.FullName -Pattern 'Include="Microsoft\.Data\.Sqlite' |
                    ForEach-Object { $bad += "  $relative($($_.LineNumber)): $($_.Line.Trim())" }
            }
            return
        }
        if ($allowed -contains $relative) { return }
        $hits = Select-String -LiteralPath $_.FullName -Pattern $patterns |
            Where-Object { $_.Line -notmatch '^\s*(///|//|\*|/\*)' }
        foreach ($hit in $hits) { $bad += "  $relative($($hit.LineNumber)): $($hit.Line.Trim())" }
    }

if ($bad.Count) {
    Write-Host 'The engine opens no SQLite file with SQL Server configured (M.ORCH-T5037): use the store (OrchestratorDb.OpenData, OpenMachine) instead of:' -ForegroundColor Red
    $bad | ForEach-Object { Write-Host $_ -ForegroundColor Red }
    exit 1
}
Write-Host 'No SQLite: only db back/migrate/status, the retire moves and the no-SQL-Server fallback open a SQLite file.' -ForegroundColor Green
exit 0
