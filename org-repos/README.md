# Repositories of the Kero-Agent organisation

The content of the GitHub organisation [Kero-Agent](https://github.com/Kero-Agent), kept here so
it is versioned with the app (the plugin template is also built into Kero's "Make a plugin"
helper). Each folder is pushed to the repository of the same name.

| Folder | Repository | Notes |
|---|---|---|
| `.github/` | `Kero-Agent/.github` | organisation profile, code of conduct, security |
| `kero-plugins/` | `Kero-Agent/kero-plugins` | the plugin directory (Actions: PR check, daily index) |
| `kero-plugin-template/` | `Kero-Agent/kero-plugin-template` | mark it as a template repository |
| `kero-plugin-api/` | `Kero-Agent/kero-plugin-api` | docs; turn on GitHub Pages (main, /) |
| `community/` | `Kero-Agent/community` | turn on Discussions |
| `pet-plaza/` | `Kero-Agent/pet-plaza` | pet friends' homes (Actions: check homes, homes.json, daily cleanup); the Kero GitHub App is installed only here |
| `kero-theme-forest/`, `kero-pets-ocean/`, `kero-github-activity/` | same names | official examples; tag `v1.0.0` to release |

`plugin-api/kero.d.ts` and `plugin-api/kero-plugin.schema.json` in the app are the originals;
copy them into the template, the API repo and the examples when they change.
