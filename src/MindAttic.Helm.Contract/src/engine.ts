import { defineContract, t, type ObjectSchema, type Schema, type Shape } from '@mindattic/electron-bridge/contract';

// The Engine API (M.ORCH-T5042, docs/SERVICES.md): the one way into the engine, served by the daemon
// (MindAttic.Orchestrator.Daemon) on the kit's loopback host at /engine, found through
// %LOCALAPPDATA%\MindAttic\Orchestrator.Engine\uihost.json and its user-only uihost.token, as UiHost's /ui is.
// Methods are `engine.<area>.<verb>`. Bump `version` when a method's shape changes; engine.ping answers it.

function method<P extends ObjectSchema<Shape>, R extends Schema>(params: P, result: R, description: string) {
  return { params, result, description };
}

export default defineContract({
  name: 'Engine',
  namespace: 'MindAttic.Helm.Engine.Contract',
  methods: {
    'engine.ping': method(
      t.object({}),
      t
        .object({
          apiVersion: t.integer().describe('The Engine API version this daemon serves.'),
          version: t.string().describe("The daemon build's version."),
          pid: t.integer(),
          startedAt: t.string().describe('ISO 8601 UTC time the daemon started.'),
          machine: t.string(),
        })
        .named('EnginePing'),
      'Whether the daemon answers, and which build it is.',
    ),
    'engine.logins.list': method(
      t.object({}),
      t
        .object({
          logins: t.array(
            t
              .object({
                email: t.string(),
                alias: t.string().describe("The login's alias, as its window and tab name it."),
                initials: t.string(),
                tabColor: t.string(),
                plan: t.nullable(t.string().describe('The plan as its sign-in names it ("Ultra", "Team · Max"); null when signed out or unnamed.')),
                planKind: t.enum(['ultra', 'team', 'other', 'none']).named('EnginePlanKind'),
                signedIn: t.boolean().describe('A Claude login is signed in here as this member (not borrowed from another).'),
                locked: t.boolean(),
              })
              .named('EngineLogin'),
          ),
        })
        .named('EngineLogins'),
      "This machine's logins under .claude-accounts, by email.",
    ),
    'engine.projects.list': method(
      t.object({}),
      t
        .object({
          projects: t.array(
            t
              .object({
                name: t.string(),
                path: t.string().describe('Its checkout on this machine.'),
                repoUrl: t.nullable(t.string()),
                cloned: t.boolean(),
              })
              .named('EngineProject'),
          ),
        })
        .named('EngineProjects'),
      "The workspace's repos (the project roster).",
    ),
  },
  state: {},
  events: {},
});
