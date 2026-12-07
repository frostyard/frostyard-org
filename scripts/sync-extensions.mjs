import { mkdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { newestVersion } from "./extension-versions.mjs";

export const indexUrl = "https://repository.frostyard.org/ext/index";
const output = new URL("../src/data/extensions.json", import.meta.url);
const labels = {
  "1password": "1Password desktop", "1password-cli": "1Password CLI", bitwarden: "Bitwarden", chatgpt: "ChatGPT", "claude-desktop": "Claude Desktop", "code-server": "code-server", coder: "Coder", debdev: "Debian development", dev: "Development tools", docker: "Docker CE", edge: "Microsoft Edge", gitdesktop: "GitDesktop", "github-copilot": "GitHub Copilot", himmelblau: "Himmelblau", incus: "Incus", k3s: "K3s", lemonade: "Lemonade", localsend: "LocalSend", lodge: "lodge", maild: "Frostmail maild", moonlight: "Moonlight", nix: "Nix", notesd: "Frostnotes notesd", obsidian: "Obsidian", podman: "Podman + Distrobox", porterd: "Porter porterd", sunshine: "Sunshine", tailscale: "Tailscale", vscode: "Visual Studio Code", voxtype: "Voxtype"
};

export async function publishedExtensions({ request = fetch, now = new Date(), strict = false } = {}) {
  const response = await request(indexUrl, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`index returned ${response.status}`);
  // The repository still lists these retired extensions: readd (superseded by
  // the lodge guide) and pilothouse (retired product, no page).
  const retired = new Set(["readd", "pilothouse"]);
  const names = (await response.text()).split(/\r?\n/).map(name => name.trim()).filter(name => name && !retired.has(name));
  if (strict && (!names.length || new Set(names).size !== names.length ||
      names.some(name => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)))) {
    throw new Error("Invalid published extension index");
  }
  if (strict) names.sort();
  return {
    source: indexUrl,
    updatedAt: now.toISOString(),
    extensions: await Promise.all(names.map(async name => {
      let version = null;
      try {
        const response = await request(`${indexUrl.replace(/index$/, "")}${name}/SHA256SUMS`, { signal: AbortSignal.timeout(5000) });
        if (response.ok) version = newestVersion(name, await response.text());
      } catch {
        // The legacy build keeps the entry even if the checksum lookup fails.
      }
      if (strict && version === null) throw new Error("Missing valid published extension version");
      return { name, label: labels[name] || name, version };
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await mkdir(new URL("../src/data/", import.meta.url), { recursive: true });
    await writeFile(output, `${JSON.stringify(await publishedExtensions(), null, 2)}\n`);
    console.log("Synced published Frostyard system extensions.");
  } catch (error) {
    console.warn(`Could not refresh extension catalog (${error.message}); using the committed snapshot.`);
    await readFile(output);
  }
}
