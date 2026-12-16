# Remote support and diagnostics (support manual)

Plain-language guide for Compass support staff. This page is the **impersonation
procedure**: how to act inside a customer's shop safely, and what the customer
sees. Deeper operator steps live in `docs/runbooks/`.

## The rule: no consent, no access

You can **never** act inside a customer's shop without their **explicit,
time-limited consent**. There is no master key and no silent access. Attempting
to start a support session without an active consent simply fails.

## How a support session works

1. **The customer grants consent.** An Owner or Admin opens
   **Settings → Support access** and grants consent for a set period — **up to 4
   hours** — optionally with a note describing the problem. Only they can do
   this; we cannot grant it for them. If they can't find it, walk them there.
2. **You start a session.** Against that active consent, start an impersonation
   session targeting the specific user whose problem you're reproducing. You get
   a session that acts **as that user** — with their permissions, not more.
3. **A banner is visible the whole time.** The customer sees an on-screen banner
   for the entire session, so support access is never hidden.
4. **Everything is audited.** Every action you take is written to the customer's
   append-only audit log showing **both identities** — you (the Compass agent)
   and the user you acted as. Nothing you do is anonymous.
5. **It ends on its own.** The session **expires automatically** at the consent
   deadline. End it yourself as soon as you're done. The customer can **revoke**
   consent at any time, which cuts off any live session immediately.

## What to tell the customer

- "I need you to grant support access from **Settings → Support access** — it
  lasts at most 4 hours and you can revoke it at any time."
- "You'll see a banner the whole time I'm in, and everything I do is logged
  under both our names."
- "I'll only act as the user we're troubleshooting, and only for what we agreed."

## Good practice

- Ask for the **shortest** consent window that fits the task.
- Target the **specific user** whose issue you're reproducing — don't act as an
  owner unless the problem is owner-specific.
- **End the session** the moment you're finished; don't rely on expiry.
- If you need more time, ask the customer to grant fresh consent rather than
  requesting a long window up front.

## Escalation

- If the customer cannot grant consent (e.g. they're locked out), that is an
  **account-recovery** matter — follow the identity runbook; do not look for a
  back door.
- A customer report of support access they did not authorise is a **security
  incident** — capture the audit entries (both identities are recorded) and
  escalate immediately.
