// Собирает все игры из games.json в dist/ и делает меню выбора.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const games = JSON.parse(readFileSync("games.json", "utf8"));
const skipInstall = process.argv.includes("--no-install");

const back = `<a href="../index.html" style="position:fixed;left:0;top:50%;z-index:2147483647;padding:12px 3px;border-radius:0 8px 8px 0;background:#111c;color:#fff;border:1px solid #fff5;font:13px/1.2 system-ui,sans-serif;text-decoration:none" title="К выбору игры" aria-label="К выбору игры">‹</a>`;

rmSync("dist", { recursive: true, force: true });
for (const { id, unfinished } of games) {
  if (unfinished) continue;
  const cwd = `games/${id}`;
  if (!skipInstall) execSync("npm ci --no-audit --no-fund", { cwd, stdio: "inherit" });
  execSync("npm run build", { cwd, stdio: "inherit" });
  const html = readFileSync(`${cwd}/dist/index.html`, "utf8");
  const end = html.lastIndexOf("</body>");
  mkdirSync(`dist/${id}`, { recursive: true });
  writeFileSync(`dist/${id}/index.html`, html.slice(0, end) + back + html.slice(end));
}

const cards = games
  .map((g) => g.unfinished
    ? `<li><div class="off"><h2>${g.title}</h2><p>${g.about}</p><em>Пока не доделана</em></div></li>`
    : `<li><a href="${g.id}/index.html"><h2>${g.title}</h2><p>${g.about}</p><span>Играть →</span></a></li>`)
  .join("\n");
writeFileSync("dist/index.html", readFileSync("menu.html", "utf8").replace("<!--GAMES-->", cards));
console.log(`\nГотово: ${games.filter((g) => !g.unfinished).length} игры в dist/`);
