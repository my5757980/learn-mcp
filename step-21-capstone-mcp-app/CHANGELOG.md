# Changelog

Every release of Stockroom Inventory, newest first. The version is the one in `package.json` and in the server's
`serverInfo`, and each deploy tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)). Versions follow
semantic versioning: a patch fixes, a minor adds without breaking a client, and a major renames or removes a tool, or
changes its input in a way that a connected client would notice.

## 0.11.0

What the first checks of 0.10.2 in ChatGPT showed. The shorter confirmation came back right six times of six.

- `invite_member` answers with `sent: false` and begins with "nothing has been sent to them". The server sends no email,
  and the manager has to pass the link on. ChatGPT had told a manager twice "Invitation sent successfully", and the
  person would have waited for nothing.

## 0.10.2

What the 25 prompts showed in ChatGPT, which has no forms.

- The confirmation that the model sends back in its second call is 36 characters, written like a UUID, instead of over
  200. ChatGPT copied one of six wrong, and the server refused what a manager had said yes to.
- A confirmation that was copied wrong says so, and the model may send it again as it was given, without asking twice.
- The question says that the user has to say yes, and `invite_member` and `remove_member` say that they ask the manager.
  They said "the person", and ChatGPT took that for the invited one, whose consent it then asked for.

Its release was also the rollback drill, on 19 December 2026: production went back to 0.10.1 (version `a59f0505`) with
one command, and 25 seconds later ten answers of ten came from 0.10.1. Then it went forward again to 0.10.2 (version
`b3c3bec4`), ten of ten, and the live isolation checks passed.

## 0.10.1

What 0.10.0 showed in claude.ai.

- `everyday-stock-work` tells the model to give the tools the person's own word for a product, with no search first.
  After "Doodh ke 2 pack phat gaye hain, kharab ho gaye. Likh do." the model searched for doodh, which also lists the
  milk powder, and asked which one, though the tools match doodh to the milk alone.
- Its description begins with what a shop says, in English or Roman Urdu. With Haiku 5.5 the model still answered
  "Cheeni kitni bachi hai?" in the chat; with Sonnet 5.5 it used the skill.

## 0.10.0

What the first pass of the 25 prompts in claude.ai showed.

- A third skill, `everyday-stock-work`, for the shop's own words. In a new chat, claude.ai's model reads the skills'
  descriptions before any tool. With two skills, both about reordering, it answered two Roman Urdu messages from a staff
  member in the chat instead of using the server: "Cheeni kitni bachi hai?" and "Doodh ke 2 pack phat gaye hain, kharab
  ho gaye. Likh do.". It even said the second one was noted.
- The WhatsApp message to a supplier names both sides: "Purchase order 17 from Al-Noor General Store to Shaheen Tea
  House". Twice the model took the shop's name in it for a wrong supplier's name, and told the person not to send it.
- `add_product` leaves the opening stock out unless the person says how much is on the shelf. The model had filled it in
  from "it is low at 6".

## 0.9.0

The first version, for staging.

- Stock, suppliers and purchase orders of one company, for its staff and its managers, with 26 tools and four screens:
  the stock table, the reorder form, the purchase order card and the dashboard.
- Sign-in, companies, roles and invitations come from the sales assistant of step 20. Its sales code, plans and
  background jobs are gone.
