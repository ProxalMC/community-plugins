# Proxal community plugins

Plugins for [Proxal](https://github.com/ProxalMC/Proxal), made by its players. Every folder here is one plugin.

## Installing one

Open the **Store** in the dashboard of Proxal (`/proxal dashboard` in the game) and click on Install. After that it is under Plugins, switched off. Whatever is merged here shows up in the store within a few minutes.

**Plugins are not locked in.** They run inside Proxal and can do whatever it can, on your computer and with your account. Everything here was checked automatically and read by a person before it was merged. That is no guarantee, so look at what a plugin asks for before you turn it on.

## Submitting yours

1. Write it. [API.md](https://github.com/ProxalMC/Proxal/blob/main/API.md) explains how, and [hello-plugin](https://github.com/ProxalMC/Proxal/tree/main/examples/hello-plugin) is a small one to start from.
2. Fork this repository and put your plugin into a folder with the name of its `id`:

   ```
   my-plugin/
     manifest.json         required
     index.js              required
     README.md             required: what it does and how to use it
     LICENSE               required: any open source license
     config.schema.json    its settings
     dashboard/tab.js      its tab in the dashboard, with tab.css if it needs one
   ```
3. In `manifest.json`, `author` is your GitHub name. Only you can change the plugin later.
4. Open a pull request with this one plugin. For an update, raise `version`.

### What is accepted

- **No unfair advantage.** Nothing that shows, does or automates what gets players banned.
- **Readable code.** Not minified, not obfuscated, no lines over 500 characters. If you write TypeScript, compile it without bundling or minifying.
- **Nothing loaded from elsewhere.** All code is in the folder. No packages, no `eval`, no other programs.
- **No more than it needs.** Ask only for the permissions you use, and say in the pull request which addresses the plugin connects to and why.
- Files are `.js`, `.json`, `.css`, `.md`, `.png` and `LICENSE`, up to 256 KB each and 1 MB together.

A check looks at the format with the same code Proxal loads plugins with, and tells you on the pull request what to fix. To run it yourself, clone Proxal next to your fork, commit, and use Node.js 24:

```bash
PR_AUTHOR=<your GitHub name> node .github/validate.mjs ../Proxal HEAD origin/main
```

Passing it does not mean a plugin is accepted. A maintainer reads the code first.

## Something wrong with a plugin?

[Open an issue](https://github.com/ProxalMC/community-plugins/issues/new) and name its author. If it does something malicious, [report it privately](https://github.com/ProxalMC/community-plugins/security/advisories/new).

## License

Each plugin is under the license in its folder. Everything else here is under [GPL-3.0](LICENSE).
