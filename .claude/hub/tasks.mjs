// ../../scripts/tasks.ts
import { execFileSync } from "node:child_process";

// ../../scripts/hub-client.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, join, relative, resolve } from "node:path";
import { gzipSync } from "node:zlib";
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
class HubError extends Error {
}
var hubSettings = () => {
  const project = process.env.STATUS_HUB_PROJECT ?? repositoryProject();
  if (!project) {
    throw new HubError(`This repository has no project in the status hub (${PROJECT_FILE}): run ${scriptCommand("hub-connect")} <project> --save, or /hub-init`);
  }
  return {
    api: (process.env.STATUS_HUB_URL ?? "https://api.mooncellar.space").replace(/\/$/, ""),
    web: (process.env.STATUS_HUB_WEB ?? "https://status.mooncellar.space").replace(/\/$/, ""),
    project
  };
};
var tokenFile = (project) => join(homedir(), ".config", "mooncellar", `${project}-hub-token`);
var readToken = (project) => {
  if (process.env.STATUS_HUB_TOKEN)
    return process.env.STATUS_HUB_TOKEN;
  const file = tokenFile(project);
  return existsSync(file) ? readFileSync(file, "utf8").trim() : undefined;
};
var hubRequest = async (method, path, body, { gzip = false } = {}) => {
  const { api, project } = hubSettings();
  const token = readToken(project);
  const connect = `${scriptCommand("hub-connect")} ${project}`;
  if (!token) {
    throw new HubError(`No hub token on this machine: run ${connect} (or /hub)`);
  }
  const json = body === undefined ? undefined : JSON.stringify(body);
  let response;
  try {
    response = await fetch(`${api}/projects/${project}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...json !== undefined && { "Content-Type": "application/json" },
        ...gzip && { "Content-Encoding": "gzip" }
      },
      body: json === undefined ? undefined : gzip ? gzipSync(json) : json
    });
  } catch (error) {
    throw new HubError(`The hub is not reachable: ${error.message}`);
  }
  const text = await response.text();
  const answer = text ? JSON.parse(text) : undefined;
  if (!response.ok) {
    const message = answer?.message ?? response.statusText;
    throw new HubError(`The hub answered ${response.status}: ${message}${response.status === 401 ? ` (${connect}, or /hub)` : ""}`);
  }
  return answer;
};

// ../../scripts/tasks.ts
var usage = () => {
  const self = scriptCommand("tasks");
  return `Tasks of a project's plan in the status hub (the plan lives there, not in the repository).

  ${self} list [--free] [--json]      tasks and their state
  ${self} show <id>                   one task with its history
  ${self} take <id> [--note <text>]   lead a task
  ${self} release <id>                let it go
  ${self} done <id>                   mark it done
  ${self} reopen <id>                 take the mark back
  ${self} add <section> "<task>" [--where …] [--depends H1,H2] [--done-when …] [--size S|M|L]
  ${self} edit <id> [--title …] [--where …] [--depends …] [--done-when …] [--size …]
  ${self} section "<title>" [--id X]  a new section (first free letter unless given)
  ${self} url                         the project's page in the hub

Actions are made for --as <name>, STATUS_HUB_AS or git user.name in lower case. Taking,
releasing or finishing a task someone else leads needs --force: share work through the hub.
The project is the one in the repository's .claude/status-hub.json (or STATUS_HUB_PROJECT);
the token is the one ${scriptCommand("hub-connect")} saved (or STATUS_HUB_TOKEN).`;
};
var ACTIONS = ["take", "release", "done", "reopen"];
var PAST = {
  take: "took",
  release: "released",
  done: "finished",
  reopen: "reopened",
  create: "added",
  edit: "edited",
  delete: "deleted",
  import: "imported the plan"
};
var option = (args, name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
var taskIds = (value) => (value ?? "").split(/[\s,]+/).map((id) => id.trim().toUpperCase()).filter(Boolean);
var stateLabel = (task) => {
  if (task.state === "done")
    return "done";
  if (task.state === "taken")
    return `led by ${task.owner ?? "?"}`;
  if (task.state === "waiting")
    return `waits for ${(task.waitsFor ?? []).join(", ")}`;
  return "free";
};
var formatPlan = (plan, free = false) => {
  const lines = [];
  for (const section of plan.sections) {
    const tasks = section.tasks.filter((task) => !free || task.state === "free");
    if (!tasks.length)
      continue;
    lines.push("", `${section.id}. ${section.title}`);
    for (const task of tasks) {
      const title = task.title.length > 90 ? `${task.title.slice(0, 89)}…` : task.title;
      lines.push(`  ${task.id.padEnd(4)} ${stateLabel(task).padEnd(22)} ${(task.size ?? "").padEnd(2)} ${title}`);
    }
  }
  return lines.join(`
`);
};
var me = () => {
  if (process.env.STATUS_HUB_AS)
    return process.env.STATUS_HUB_AS;
  try {
    const name = execFileSync("git", ["config", "user.name"], {
      encoding: "utf8"
    }).trim();
    return name.toLowerCase().replace(/[^a-z0-9-]/g, "-") || "unknown";
  } catch {
    return "unknown";
  }
};
var findTask = (plan, id) => {
  for (const section of plan.sections) {
    const task = section.tasks.find((item) => item.id === id.toUpperCase());
    if (task)
      return { task, section };
  }
  throw new HubError(`No task ${id.toUpperCase()} in the plan (${scriptCommand("tasks")} list)`);
};
var getPlan = () => hubRequest("GET", "/plan");
var run = async (args) => {
  const [command, ...rest] = args;
  const id = rest[0];
  if (command === "url") {
    const { web, project } = hubSettings();
    console.log(`${web}/${project}`);
    return 0;
  }
  if (command === "list") {
    const plan = await getPlan();
    if (rest.includes("--json")) {
      console.log(JSON.stringify(plan));
      return 0;
    }
    console.log(formatPlan(plan, rest.includes("--free")) || "No tasks.");
    return 0;
  }
  if (command === "show" && id) {
    const { task, section } = findTask(await getPlan(), id);
    console.log(`${task.id} — ${task.title}`);
    console.log(`Section: ${section.id}. ${section.title}`);
    console.log(`Where: ${task.where ?? "—"}`);
    console.log(`Depends on: ${(task.depends ?? []).join(", ") || "—"}`);
    console.log(`Done when: ${task.doneWhen ?? "—"}`);
    console.log(`Size: ${task.size ?? "—"}`);
    console.log(`State: ${stateLabel(task)}${task.note && task.state === "taken" ? ` (${task.note})` : ""}`);
    const events = await hubRequest("GET", `/plan/events?task=${encodeURIComponent(task.id)}`).catch(() => []);
    for (const event of events.slice(0, 5)) {
      const text = event.text ? ` — ${event.text}` : "";
      console.log(`  ${event.at.slice(0, 16).replace("T", " ")} UTC ${event.by} ${PAST[event.action] ?? event.action}${text}`);
    }
    return 0;
  }
  if (ACTIONS.includes(command) && id) {
    const { task } = findTask(await getPlan(), id);
    const who = option(rest, "--as") ?? me();
    const note = option(rest, "--note");
    await hubRequest("POST", `/plan/tasks/${encodeURIComponent(task.id)}/${command}`, {
      as: who,
      ...note && { note },
      ...rest.includes("--force") && { force: true }
    });
    console.log(`${task.id}: ${PAST[command]} (${who})`);
    return 0;
  }
  if (command === "add" && rest.length >= 2) {
    const [section, title] = rest;
    const before = new Set((await getPlan()).sections.flatMap((item) => item.tasks.map((task) => task.id)));
    const depends = taskIds(option(rest, "--depends"));
    const plan = await hubRequest("POST", "/plan/tasks", {
      section: section.toUpperCase(),
      title,
      ...option(rest, "--where") && { where: option(rest, "--where") },
      ...depends.length && { depends },
      ...option(rest, "--done-when") && {
        doneWhen: option(rest, "--done-when")
      },
      ...option(rest, "--size") && { size: option(rest, "--size") }
    });
    const added = plan.sections.flatMap((item) => item.tasks).filter((task) => !before.has(task.id)).map((task) => task.id);
    console.log(`Added ${added.join(", ")} to section ${section.toUpperCase()}`);
    return 0;
  }
  if (command === "edit" && id) {
    const { task } = findTask(await getPlan(), id);
    const fields = {};
    for (const [key, flag] of [
      ["title", "--title"],
      ["where", "--where"],
      ["doneWhen", "--done-when"],
      ["size", "--size"]
    ]) {
      const value = option(rest, flag);
      if (value !== undefined)
        fields[key] = value;
    }
    if (rest.includes("--depends"))
      fields.depends = taskIds(option(rest, "--depends"));
    if (!Object.keys(fields).length) {
      console.log("Nothing to change: --title, --where, --depends, --done-when, --size");
      return 2;
    }
    await hubRequest("PATCH", `/plan/tasks/${encodeURIComponent(task.id)}`, fields);
    console.log(`${task.id}: edited`);
    return 0;
  }
  if (command === "section" && id) {
    const before = new Set((await getPlan()).sections.map((item) => item.id));
    const sectionId = option(rest, "--id");
    const plan = await hubRequest("POST", "/plan/sections", {
      title: id,
      ...sectionId && { id: sectionId.toUpperCase() }
    });
    const added = plan.sections.find((item) => !before.has(item.id));
    console.log(`Added section ${added?.id ?? "?"}: ${id}`);
    return 0;
  }
  console.log(usage());
  return 2;
};
var cli = async () => {
  try {
    process.exit(await run(process.argv.slice(2)));
  } catch (error) {
    if (!(error instanceof HubError))
      throw error;
    console.error(error.message);
    process.exit(1);
  }
};
if (false)
  ;

// ../../scripts/hub-connector/tasks.ts
await cli();
