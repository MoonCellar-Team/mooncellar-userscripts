// ../../scripts/hub-connect.ts
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, mkdirSync as mkdirSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { createServer } from "node:http";
import { homedir, hostname, userInfo } from "node:os";
import { dirname as dirname2, join as join2 } from "node:path";

// ../../scripts/hub-client.ts
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
var PROJECT_FILE = join(".claude", "status-hub.json");
var scriptCommand = (script) => {
  const self = process.argv[1] ?? "";
  const near = relative(process.cwd(), dirname(self)) || ".";
  const dir = near.startsWith("..") ? dirname(self) : near;
  const runtime = process.versions.bun ? "bun" : "node";
  return `${runtime} ${join(dir, `${script}${extname(self) || ".ts"}`)}`;
};
var findProjectFile = (from = process.cwd()) => {
  for (let dir = resolve(from);; dir = dirname(dir)) {
    const file = join(dir, PROJECT_FILE);
    if (existsSync(file))
      return file;
    if (dirname(dir) === dir)
      return;
  }
};
var repositoryProject = () => {
  const file = findProjectFile();
  if (!file)
    return;
  try {
    const { project } = JSON.parse(readFileSync(file, "utf8"));
    return typeof project === "string" && project ? project : undefined;
  } catch {
    return;
  }
};
var saveRepositoryProject = (project) => {
  const current = repositoryProject();
  if (current) {
    return current === project ? `This repository already belongs to ${project}` : `This repository belongs to ${current} (${findProjectFile()}), left as it is`;
  }
  let root = process.cwd();
  try {
    root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {}
  const file = join(root, PROJECT_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ project }, null, 2)}
`);
  return `This repository now belongs to ${project}: ${file}`;
};

// ../../scripts/hub-connect.ts
var usage = () => {
  const self = scriptCommand("hub-connect");
  return `Connect this machine or a CI to a project of the status hub.

  ${self} [<project>] [--name <name>] [--file <path>] [--save]
  ${self} [<project>] --secret <NAME> [--repo <owner/repo>]

Opens the hub in the browser; after "Allow" the token is saved to the file
(default ~/.config/mooncellar/<project>-hub-token) or stored as a GitHub Actions
secret through gh. Without <project>, the one in the repository's
.claude/status-hub.json. A project that does not exist yet is created on the same
page: --title <name> and --blocks plan,decomp suggest its name and blocks.
--save records the project in .claude/status-hub.json of this repository.
--no-open only prints the link.`;
};
var TIMEOUT_MS = 10 * 60 * 1000;
var option = (args, name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
var openInBrowser = (url) => {
  const [command, ...rest] = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
  const child = spawn(command, rest, { stdio: "ignore", detached: true });
  child.on("error", () => console.log("Could not open a browser; open the link above by hand."));
  child.unref();
};
var store = (token, args, project) => {
  const secret = option(args, "--secret");
  if (secret) {
    const repo = option(args, "--repo");
    const gh = spawnSync("gh", ["secret", "set", secret, ...repo ? ["--repo", repo] : []], { input: token, stdio: ["pipe", "inherit", "inherit"] });
    if (gh.status !== 0)
      throw new Error(`gh could not set the secret ${secret}`);
    return `GitHub secret ${secret}${repo ? ` of ${repo}` : ""}`;
  }
  const file = option(args, "--file") ?? join2(homedir(), ".config", "mooncellar", `${project}-hub-token`);
  mkdirSync2(dirname2(file), { recursive: true });
  writeFileSync2(file, token, { mode: 384 });
  chmodSync(file, 384);
  return file;
};
var page = (response, title, text) => {
  response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;background:#191d24;color:#e6e6ea;display:grid;place-items:center;height:100vh;margin:0"><div style="max-width:32rem;text-align:center"><h1>${title}</h1><p>${text}</p></div>`);
};
var cli = async () => {
  const args = process.argv.slice(2);
  const project = args[0] && !args[0].startsWith("-") ? args[0] : repositoryProject();
  if (!project) {
    console.log(usage());
    process.exit(2);
  }
  const hub = option(args, "--hub") ?? "https://status.mooncellar.space";
  const api = option(args, "--api") ?? "https://api.mooncellar.space";
  const name = option(args, "--name") ?? (option(args, "--secret") ? "CI" : `${userInfo().username}@${hostname()}`);
  const state = randomBytes(24).toString("base64url");
  let finish = () => {};
  const done = new Promise((resolve) => finish = resolve);
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/callback") {
      response.writeHead(404).end("Not found");
      return;
    }
    const code = url.searchParams.get("code");
    if (url.searchParams.get("state") !== state || !code) {
      page(response, "Wrong link", "This answer does not belong to the waiting command.");
      return;
    }
    try {
      const exchange = await fetch(`${api}/projects/${project}/tokens/exchange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code })
      });
      const answer = await exchange.json().catch(() => ({}));
      if (!exchange.ok)
        throw new Error(answer.message ?? `The hub answered ${exchange.status}`);
      const where = store(answer.token, args, project);
      const saved = args.includes("--save") ? `
${saveRepositoryProject(project)}.` : "";
      finish(`Connected as "${answer.name}". The token is in ${where}.${saved}`);
      page(response, "Connected", "The token is saved. You can close this tab.");
    } catch (error) {
      finish(error);
      page(response, "Not connected", error.message);
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address();
  const title = option(args, "--title");
  const blocks = option(args, "--blocks");
  const link = `${hub}/connect?${new URLSearchParams({
    project,
    name,
    port: String(port),
    state,
    ...title && { title },
    ...blocks && { blocks }
  })}`;
  console.log(`Allow "${name}" in the browser:
  ${link}`);
  if (!args.includes("--no-open"))
    openInBrowser(link);
  const timer = setTimeout(() => finish(new Error("Nobody allowed the connection in 10 minutes")), TIMEOUT_MS);
  const result = await done;
  clearTimeout(timer);
  setTimeout(() => {
    server.closeAllConnections();
    server.close();
  }, 200);
  if (result instanceof Error) {
    console.error(result.message);
    process.exit(1);
  }
  console.log(result);
};
if (false)
  ;

// ../../scripts/hub-connector/hub-connect.ts
await cli();
