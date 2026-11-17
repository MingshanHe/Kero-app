# Kero plugins · Kero 插件目录

The list of plugins Kero shows in **Settings → Plugins → Browse**. Kero reads `index.json` once a
day (from GitHub, or the jsDelivr mirror). 这是 Kero「设置 → 插件 → 浏览」里显示的插件目录。

## Add your plugin · 提交你的插件

1. Build it from [kero-plugin-template](https://github.com/Kero-Agent/kero-plugin-template) and
   publish a release (tag `v1.0.0`; the template's workflow attaches `plugin.zip`).
2. Open a pull request that adds **one entry** at the end of `plugins.json`:
   ```json
   { "id": "my-plugin", "repo": "you/kero-my-plugin", "kind": "code",
     "name": { "zh": "…", "en": "…" }, "description": { "zh": "…", "en": "…" },
     "author": "you", "tags": ["…"] }
   ```
3. The check runs automatically: the repository belongs to you, the latest release has a valid
   `plugin.zip`, the manifest matches, nothing the sandbox forbids. Its summary lists the
   permissions and network hosts.
4. Themes, pet packs and templates are merged when the check passes. **Code plugins** are read by
   a maintainer once (permissions, hosts, what the code sends) before merging.
5. After merging, the index is rebuilt; Kero shows it the next day.

Updates need no pull request: publish a new release with a higher version. The daily build checks
it and records its sha256; if it fails, the last good version stays. When an update asks for new
permissions, Kero asks the user again.

## How Kero trusts what it installs

- `index.json` records each version's download URL and **sha256**; Kero refuses a zip that doesn't
  match, so a release can't be swapped after it was checked.
- Code plugins run in a sandbox and can only use what the user allowed; network access is limited
  to the hosts in their manifest (checked again by Kero itself).
- `blocklist.json` removes a plugin (or a version); Kero turns it off on the user's computer.

Report a harmful plugin in [community](https://github.com/Kero-Agent/community/issues).
