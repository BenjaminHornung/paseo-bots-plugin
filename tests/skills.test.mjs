import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("imports resources into one workspace and hides disabled skills from discovery", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "paseo-bot-skills-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "source", "weekly");
  await mkdir(source, { recursive: true });
  await writeFile(join(source, "SKILL.md"), "---\nname: weekly\ndescription: Draft a report\n---\nGroup by project.\n");
  await writeFile(join(source, "template.md"), "# Report");
  const { createSkills } = await import("../server/skills.ts");
  const first = createSkills(join(root, "first", "workspace"));
  const second = createSkills(join(root, "second", "workspace"));
  assert.equal((await first.import(source))[0].id, "weekly");
  assert.equal(await readFile(join(root, "first/workspace/.agents/skills/weekly/template.md"), "utf8"), "# Report");
  assert.deepEqual(await first.available(), [{ id: "weekly", description: "Draft a report" }]);
  assert.deepEqual(await first.readEnabled("weekly"), { id: "weekly", description: "Draft a report",
    body: "Group by project.", path: join(root, "first/workspace/.agents/skills/weekly/SKILL.md") });
  await assert.rejects(first.import(source), /SKILL_EXISTS/);
  await first.toggle("weekly", false);
  assert.equal((await first.list())[0].enabled, false);
  assert.deepEqual(await first.available(), []);
  await assert.rejects(first.readEnabled("weekly"), /SKILL_NOT_FOUND/);
  await assert.rejects(second.readEnabled("weekly"), /SKILL_NOT_FOUND/);
  await assert.rejects(readFile(join(root, "first/workspace/.agents/skills/weekly/SKILL.md")), /ENOENT/);
  assert.deepEqual(await second.list(), []);
  await first.toggle("weekly", true);
  assert.equal((await first.list())[0].enabled, true);
});

test("maps only supported public skill links to a GitHub repository", async () => {
  const { parseSkillLink } = await import("../server/skills.ts");
  assert.deepEqual(parseSkillLink("https://skills.sh/vercel-labs/skills/find-skills"), {
    repo: "https://github.com/vercel-labs/skills.git", name: "find-skills",
  });
  assert.deepEqual(parseSkillLink("https://github.com/owner/repo/tree/main/skills/foo"), {
    repo: "https://github.com/owner/repo.git", ref: "main", path: "skills/foo",
  });
  assert.throws(() => parseSkillLink("https://github.com.evil.example/owner/repo"), /INVALID_SKILL_SOURCE/);
});

test("Bot edits can be restored and cannot overwrite a user-created Skill", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "paseo-bot-skills-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createSkills } = await import("../server/skills.ts");
  const skills = createSkills(join(root, "workspace"));
  await skills.write({ id: "me", description: "User", body: "Original" }, "user", true);
  await assert.rejects(skills.write({ id: "me", description: "Changed", body: "Agent edit" }, "bot", false), /SKILL_USER_OWNED/);
  await skills.write({ id: "bot", description: "Bot", body: "First" }, "bot", true);
  await skills.write({ id: "bot", description: "Revision", body: "Second" }, "bot", false);
  assert.equal((await skills.list()).find((item) => item.id === "bot").canRestore, true);
  await skills.restore("bot", "user");
  assert.equal((await skills.list()).find((item) => item.id === "bot").body, "First");
});

test("one assistant cannot import a private Skill from another assistant's directory", async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "paseo-bot-skills-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { createSkills } = await import("../server/skills.ts");
  const privateRoot = join(root, "bots");
  const other = join(privateRoot, "other", "workspace");
  await createSkills(other, privateRoot).write({ id: "other", description: "Private", body: "Private" }, "bot", true);
  const skills = createSkills(join(privateRoot, "mine", "workspace"), privateRoot);
  await assert.rejects(skills.preview(join(other, ".agents", "skills", "other")), /INVALID_SKILL_SOURCE/);
  assert.deepEqual(await skills.list(), []);
});
