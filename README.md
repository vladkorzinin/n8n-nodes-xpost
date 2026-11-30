# n8n-nodes-xpost

This is an n8n community node for [xpost](https://xpost.to). Use it to post and schedule to X, Instagram, LinkedIn, Facebook, TikTok, YouTube, Threads, Bluesky and Pinterest from your workflows, read back whether each post went out, and start a workflow when a post is published or fails.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Compatibility](#compatibility) · [Usage](#usage) · [Resources](#resources)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. The package name is `n8n-nodes-xpost`.

## Operations

**xpost** node

- **Post → Create**: post now, at a set time, in the next free slot of your xpost posting schedule, or save a draft. Attach pictures, videos or a PDF from the input item's binary fields and/or public links, in order. Optional per-network settings (for example an Instagram story, or the first comment on X).
- **Post → Get**: the post and its delivery on each account: the live link, or the reason it failed.
- **Post → Get Many**: recent posts, filtered by status and/or scheduled time.
- **Post → Get Metrics**: views, likes, comments, shares, reach and saves of a published post, one item per account.
- **Post → Delete**: deletes a post that has not gone out (scheduled, draft, waiting for approval or failed). Nothing already published is removed.
- **Account → Get Many**: the social accounts connected to your xpost project, with the reference to use when posting (for example `x:yourname`).

**xpost Trigger** node (polling)

- **Post Published**: once per post that went out on all or some of its accounts, with every live link.
- **Post Failed**: once per post that could not go out on one or more accounts, with the reason for each.

The trigger only reports posts that change after it is switched on.

## Credentials

You need an xpost account with at least one connected social account.

1. Sign in at [xpost.to](https://xpost.to) and open **AI agents** (`https://xpost.to/app/agent`).
2. Under **Keys**, name a key (for example `n8n`) and click **Create key**.
3. Copy the key — it is shown only once.
4. In n8n, create an **Xpost API** credential and paste the key into **API Key**. n8n checks it as you save.

A key reaches one xpost project: the accounts connected there, and nothing else.

## Compatibility

Built with `@n8n/node-cli` and tested with n8n 2.x. Requires n8n 1.0 or later.

## Usage

**Post a new blog article everywhere.** RSS Feed Trigger → xpost (Post → Create): Accounts = your accounts, Caption = `{{ $json.title }} {{ $json.link }}`, When to Post = Next Queue Slot.

**Post a picture from a form or a drive.** Any node that outputs a file (Google Drive → Download, Form Trigger, HTTP Request) → xpost (Post → Create) with **Options → Input Binary Fields** = `data`. Several files: `data, data2`, in the order they should appear.

**Get told when something did not go out.** xpost Trigger (Post Failed) → Slack or Email: send `{{ $json.failed_platforms }}` and `{{ $json.deliveries }}`; each delivery carries `error`, a sentence you can act on.

**Collect the links.** xpost Trigger (Post Published) → Google Sheets (Append): `{{ $json.caption }}`, `{{ $json.post_urls }}`.

Times without a time zone are read in the workflow's time zone. Files over 4 MB are uploaded through xpost's upload slot; the most it takes for one file is 100 MB.

## Resources

- [xpost](https://xpost.to)
- [xpost API reference](https://xpost.to/docs/api) and [OpenAPI spec](https://xpost.to/api/v1/openapi.json)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
