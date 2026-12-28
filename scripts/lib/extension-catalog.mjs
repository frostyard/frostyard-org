import { newestVersion } from "../extension-versions.mjs";

export const indexUrl = "https://repository.frostyard.org/ext/index";
const labels = {
  "1password": "1Password desktop", "1password-cli": "1Password CLI", bitwarden: "Bitwarden", chatgpt: "ChatGPT", "claude-desktop": "Claude Desktop", "code-server": "code-server", coder: "Coder", debdev: "Debian development", dev: "Development tools", docker: "Docker CE", edge: "Microsoft Edge", gitdesktop: "GitDesktop", "github-copilot": "GitHub Copilot", himmelblau: "Himmelblau", incus: "Incus", k3s: "K3s", lemonade: "Lemonade", localsend: "LocalSend", moonlight: "Moonlight", nix: "Nix", notesd: "Frostnotes notesd", obsidian: "Obsidian", podman: "Podman + Distrobox", sunshine: "Sunshine", tailscale: "Tailscale", vscode: "Visual Studio Code", voxtype: "Voxtype"
};

// The published repository can keep serving old, signed extension artifacts.
// Do not list these components, even if the index still names them.
const retired = new Set(["frostmarks", "lodge", "maild", "pilothouse", "porterd", "readd"]);
export const isRetiredExtension = name => retired.has(name);

export async function publishedExtensions({ request = fetch, now = new Date() } = {}) {
  const response = await request(indexUrl, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`index returned ${response.status}`);
  const names = (await response.text()).split(/\r?\n/).map(name => name.trim()).filter(name => name && !isRetiredExtension(name));
  return {
    source: indexUrl,
    updatedAt: now.toISOString(),
    extensions: await Promise.all(names.map(async name => {
      let version = null;
      try {
        const response = await request(`${indexUrl.replace(/index$/, "")}${name}/SHA256SUMS`, { signal: AbortSignal.timeout(5000) });
        if (response.ok) version = newestVersion(name, await response.text());
      } catch {
        // Keep the entry even if the checksum lookup fails.
      }
      return { name, label: labels[name] || name, version };
    })),
  };
}
