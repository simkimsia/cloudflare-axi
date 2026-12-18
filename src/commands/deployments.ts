import { rejectExtraArgs } from "../args.js";
import {
  configArgs,
  configRunOptions,
  configSource,
  envArgs,
  envSuffix,
  wranglerConfigSuffix,
  takeConfig,
  takeEnv,
  withConfigContext,
} from "../config.js";
import { relativeTime, renderHelp, renderList, renderOutput } from "../toon.js";
import { wranglerJson } from "../wrangler.js";

export const DEPLOYMENTS_HELP = `usage: cloudflare-axi deployments [--config <path>] [--env <name>]
Lists the 10 most recent deployments of the Worker configured in the current directory
(wrangler.toml / wrangler.jsonc), or in the config given by --config.
Directory-scoped, like \`wrangler deployments list\`.
flags[2]:
  --config <path> (the Worker's wrangler config; wrangler runs from its directory, so no cd is needed)
  --env <name> (a named Wrangler environment such as production; must be an env.<name> section of that config)
examples:
  cloudflare-axi deployments
  cloudflare-axi deployments --config ~/Projects/my-worker/wrangler.toml
  cloudflare-axi deployments --env production --config infra/wrangler.jsonc
`;

const USAGE = "cloudflare-axi deployments [--config <path>] [--env <name>]";

/**
 * `wrangler deployments list --json`, from cwd or from the config's directory,
 * for the config's top-level Worker or an already validated named `env`.
 * `timeoutMs` bounds the spawn (the dashboard passes one).
 */
export function listDeployments(
  config: string | undefined,
  timeoutMs?: number,
  env?: string,
): Promise<WranglerDeployment[]> {
  return withConfigContext(config, () =>
    wranglerJson<WranglerDeployment[]>(
      ["deployments", "list", "--json", ...envArgs(env), ...configArgs(config)],
      { ...configRunOptions(config), timeoutMs },
    ),
  );
}

/** Shape of `wrangler deployments list --json` entries (wrangler 4.x). */
export interface WranglerDeployment {
  id: string;
  source?: string;
  strategy?: string;
  author_email?: string;
  created_on: string;
  annotations?: Record<string, string>;
  versions?: { version_id: string; percentage: number }[];
}

/** `<version_id> (<percentage>%)` per version, `; `-joined, or "unknown". */
function versionsCell(d: WranglerDeployment): string {
  if (!d.versions || d.versions.length === 0) return "unknown";
  return d.versions.map((v) => `${v.version_id} (${v.percentage}%)`).join("; ");
}

export function toDeploymentRows(
  deployments: WranglerDeployment[],
): Record<string, unknown>[] {
  return deployments.map((d) => ({
    created: relativeTime(d.created_on),
    author: d.author_email ?? "unknown",
    source: d.source ?? "unknown",
    message: d.annotations?.["workers/message"] ?? "",
    versions: versionsCell(d),
  }));
}

export async function deploymentsCommand(args: string[]): Promise<string> {
  const rest = [...args];
  const config = takeConfig(rest);
  const env = takeEnv(rest, config);
  rejectExtraArgs("deployments", rest, USAGE);
  const deployments = await listDeployments(config, undefined, env);
  const target = env ? ` (env ${env})` : "";

  if (deployments.length === 0) {
    return `deployments: 0 deployments found for the Worker configured in ${configSource(config)}${target}`;
  }

  // wrangler sorts oldest-first; newest-first reads better for agents.
  const rows = toDeploymentRows([...deployments].reverse());
  const suffix = `${envSuffix(env)}${wranglerConfigSuffix(config)}`;

  return renderOutput([
    `count: ${deployments.length} deployments (newest first)${target}`,
    renderList("deployments", rows),
    renderHelp([
      `Run \`wrangler deployments status${suffix}\` for the active deployment`,
      `Run \`wrangler versions list${suffix}\` for uploaded versions`,
    ]),
  ]);
}
