# astraeuscms-admin

A local-first repository editor for Astro, provided as an Astro integration. It injects an `/admin` route and packages the host repository's `.git` directory into the site's public output.

## Install

```sh
npm install astraeuscms-admin
```

```js
import { defineConfig } from 'astro/config';
import admin from 'astraeuscms-admin';

export default defineConfig({
  integrations: [admin()],
});
```

Requires Node.js `>=22.23.4` and Astro `^7.4.8`. The integration requires the Git CLI and a normal, non-bare, full-history clone checked out to a named branch. `astro build` requires a clean working tree; `astro dev` permits local changes.

Generate an SPDX software bill of materials from the repository root with npm `>=9.9.0`:

```sh
npm run --silent sbom --workspace=astraeuscms-admin > astraeuscms-admin.spdx.json
```

The public snapshot is written to `public/admin/base-git.zip` and `public/admin/snapshot.json`. The ZIP contains the repository's full Git history and may be encrypted with `ASTRAEUSCMS_SNAPSHOT_KEY_HEX`, a 32-byte key encoded as 64 hexadecimal characters. Without the key, the snapshot is plaintext. Do not publish repository history or configuration you do not intend to expose.
