# Open Source Notices: Mark7

Mark7 includes open-source software. We thank its authors.

## Chatwoot
Copyright (c) 2017-2026 Chatwoot Inc.
Licensed under the MIT (Expat) License, excluding the `enterprise/` directory, which Mark7 does not use.
Source: https://github.com/chatwoot/chatwoot

## Activepieces
Copyright (c) 2020-2024 Activepieces Inc.
Licensed under the MIT (Expat) License, excluding the `packages/ee/` and `packages/server/api/src/app/ee` directories, which Mark7 does not enable.
Source: https://github.com/activepieces/activepieces

## Mark7 Portal dependencies (portal/)
| Package | Licence | Copyright |
|---|---|---|
| pg (node-postgres) and its helpers pg-pool, pg-protocol, pg-types, pg-connection-string, pgpass, postgres-array, postgres-bytea, postgres-date, postgres-interval, xtend, pg-cloudflare | MIT | Brian Carlson and contributors |
| split2, pg-int8 | ISC | Matteo Collina; Charmander |
| bcryptjs | BSD-3-Clause | Nevins Bartolomeo, Shane Girish, Daniel Wirtz |
| nodemailer | MIT-0 | Andris Reinman |
| Node.js (node:22-alpine image) | MIT | OpenJS Foundation and contributors |
| PostgreSQL (postgres:16-alpine image) | PostgreSQL Licence | PostgreSQL Global Development Group |

The full licence texts ship inside each package in `portal/node_modules/<package>/LICENSE` (and in the built image).
Fonts on the portal (Space Grotesk, Inter) are served by Google Fonts under the SIL Open Font License 1.1.

### BSD-3-Clause (bcryptjs)
Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met: (1) Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer. (2) Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution. (3) Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission. THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES ARE DISCLAIMED.

## MIT License
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Mark7 is a trademark of its owner. Chatwoot and Activepieces are trademarks of their respective owners and are not affiliated with Mark7.
