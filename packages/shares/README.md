# Directus Shares

Share a single item with someone who doesn't have a Directus account.

Directus is [removing the built-in Shares feature](https://github.com/directus/directus/pull/28544). This
extension puts the capability back as a normal extension: a share record, a public page to view it, and a
panel in the item editor to create and revoke links.

It is not a port of the core code. The core feature synthesised permissions for a share session and handed
it a real Directus token; an extension can't hook into the permission system that way, so this takes a
different route that is narrower on purpose. [What's different](#differences-from-the-built-in-feature)
spells out where that shows.

---

## Install

```bash
npm install
npm run build
```

Copy the extension into your Directus `extensions` directory and restart:

```
extensions/
└── directus-extension-shares/
    ├── package.json
    └── dist/
```

On first boot it creates a `shares` collection to store links in. Nothing else is touched.

> If a collection called `shares` already exists and isn't this one, the extension logs an error and stays
> inactive rather than writing to it. Rename yours, or fork this and change `SHARES_COLLECTION`.

## Set it up

**1. Add the panel to a collection.** In *Settings → Data Model*, pick the collection you want to share
items from and create a field of type **Presentation & Aliases → Shares**. It renders in the item editor
and needs no database column.

**2. Give people permission.** Links live in the `shares` collection, so ordinary policies decide who can
work with them:

| Action on `shares` | Who it lets in |
| --- | --- |
| `read` | See the links on an item |
| `create` | Create a link |
| `delete` | Revoke a link |

These permissions are for *managing* links in the admin app. **Opening a link needs none of them** — the
viewer loads the share record with a direct database query and reads the item with elevated access, so you
never expose `shares` (or the shared collection) to the public role.

A creator also has to be able to **read the item they're sharing** — the extension replays the read as them
and refuses if Directus does. Without that check, `create` on `shares` would be a way to publish anything.

## Using a link

A link looks like `https://your-directus.example.com/share/<id>`. Opening it serves a standalone page with
the item on it — no Directus account, no app shell, no JavaScript required beyond sizing rich-text frames.

Each link can carry:

- **A password.** Hashed with scrypt; the recipient gets a password form before anything is read.
- **A start and end date.** Outside the window the page says so instead of 404ing.
- **A maximum number of uses.** Counted per visitor, not per request — a recipient can reload the page.
- **A field list.** What the link exposes. Empty means the item's own fields.

### Fields

The field list is the main thing to understand, because it is the whole access control model.

- Leave it empty and the link exposes the item's own columns (`*`). Related records come back as keys, not
  as expanded objects — so a link never reaches further than the item you shared.
- Add paths to pull related data in: `author.first_name`, `images.directus_files_id.*`, `tags.*`.
- Paths use the same syntax as the `fields` query parameter. An unresolvable path is quietly ignored by
  Directus, so check the link after creating it if you expected nested data.

Fields the project hides in the admin app stay hidden on the page too, unless the link names them.

## HTTP API

Everything is under `/share` (singular). Only `/invite` needs a Directus session.

| | |
| --- | --- |
| `GET /share/:id` | The viewer page. Serves the password form when one is needed. |
| `POST /share/:id/auth` | Submit a password. Form post from the viewer, or JSON with `Accept: application/json`. |
| `GET /share/:id/info` | Metadata only — name, collection, whether a password is needed, uses left. Never any data. |
| `GET /share/:id/item` | The shared item as JSON. For building your own front-end. |
| `GET /share/:id/assets/:fileId` | A file the item references. Supports `width`, `height`, `fit`, `quality`, `format`, `download`. |
| `POST /share/:id/invite` | Email the link. Body `{ "emails": ["a@example.com"] }`. Requires a logged-in user who can read the share. |

Managing links is the ordinary items API — `/items/shares` — so the SDK, flows and the app all work on them
without anything extra.

```js
// Create a link that expires in a week
const share = await client.request(
  createItem('shares', {
    name: 'Draft for review',
    collection: 'articles',
    item: '42',
    fields: ['title', 'body', 'hero.*'],
    date_end: new Date(Date.now() + 7 * 864e5).toISOString(),
  }),
);

const url = `https://your-directus.example.com/share/${share.id}`;
```

## How access works

A link is a capability, and the extension is the only thing that honours it.

- **Reads are built server-side.** The collection, the primary key and the field list all come from the
  stored record. Nothing from the request shapes the query, so appending `?fields=*.*` or a filter to any of
  these URLs changes nothing — the link cannot be widened by whoever holds it.
- **The session is not a Directus token.** Passing a password mints a signed, HTTP-only cookie scoped to
  that one link's path. It is meaningless to `/items`, `/assets`, GraphQL and the rest of the API.
- **Files are allow-listed.** `/share/:id/assets/:fileId` serves a file only if the shared payload actually
  references it, including images embedded in rich text. Any other id is refused.
- **Sharing is gated on reading.** A link can only be created by someone who can already read the item.
- **The page is locked down.** Served with a strict `Content-Security-Policy`, `frame-ancestors 'none'`,
  `noindex`, and `Cache-Control: no-store` so a link never lands in a shared cache. Stored values are
  escaped, and rich text is rendered inside a sandboxed iframe that cannot execute scripts — so content
  authored in the CMS can't run as script on your Directus origin.
- **Password guesses are throttled** per IP and link, in memory.

What it deliberately does not do: grant any access to the rest of the API, allow writes, or let a link
reach a second item.

## Differences from the built-in feature

| | Built-in Shares | This extension |
| --- | --- | --- |
| Storage | `directus_shares` system collection | regular `shares` collection |
| What a link can read | a share role's permissions, intersected with the creator's, plus every item relationally reachable from the shared one | the shared item, through an explicit field list |
| Session | a real Directus token with a `share` claim — worked across the whole API | a signed cookie that only this extension's routes accept |
| Viewer | `/admin/shared/:id`, the item form rendered read-only inside the app | `/share/:id`, a standalone server-rendered page |
| `max_uses` | counted on every login, so a reload could consume one | counted per visitor; a recipient can reload |
| Password hashing | argon2 | scrypt, from Node's standard library — no native dependency to build |
| Email invite | yes | yes |
| Share role | yes | replaced by the field list |

The field list is the real trade. The core feature walked the relational graph and generated permissions so
a share could browse whatever hung off the item. An extension can't inject permissions, so instead you say
what a link exposes. It's more typing for deeply nested content, and it fails closed: a link shows what you
listed and nothing else.

The viewer is also a plainer page than the core one, which reused the item form. For an external recipient
that's usually the point; if you want your own design, `GET /share/:id/item` gives you the data.

## Development

```bash
npm run dev        # rebuild on change
npm run build
npm test           # unit tests
npm run typecheck
```

Tests cover the parts where a mistake is a security bug: password hashing and verification, session
signing, the file allow-list, the field list, HTML escaping and the rich-text sandbox.

## Notes

- Deleting an item revokes its links. Links that expired over 30 days ago are swept daily at 03:00.
- `times_used` can't be written through the API, so a usage limit can't be reset by editing the record.
- Passwords read back as `**********`. Sending that value back in an update leaves the stored hash alone.
- The endpoint is served from `/share`, not `/shares`. Core mounts its own `/shares` router before any
  extension's, so sharing that path would mean core answered every request and this never ran — and because
  core's handler reads with the caller's permissions, an anonymous visitor would get a `FORBIDDEN` that
  looks like it came from here. `/share` is free on every version, so **this extension also runs side by
  side with the built-in feature**, which makes it usable before you upgrade. The boot check warns if
  anything else ever takes `/share`.
