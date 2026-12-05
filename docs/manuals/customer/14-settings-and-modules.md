# Settings and modules

Your COMDIGIT POS is configured, never custom-coded. What your shop can do is
decided by two things: the **modules** you are licensed for and have turned on,
and the **settings** that tune how each module behaves. Both are managed from
the back office (the admin screens arrive in a later release; today they are set
through the API and provisioning).

## Modules

A **module** is a feature area — selling (`pos-core`), customers, loyalty,
batches & expiry, purchasing, and so on. A module is available only when it is
**licensed** (part of what you bought from Compass) **and enabled** for your
business.

- **Always-on modules** — identity, organisation, access control, settings, the
  basic catalogue and inventory, the audit log, sync and printing — are the
  spine every shop has. They are never licensed separately and cannot be turned
  off.
- **Licensable modules** are turned on and off to match how you work. Turning a
  module off hides its screens and refuses its actions immediately.

Some modules depend on others. For example **Customer credit** needs
**Customers**, and **Pharmacy** needs **Batches & expiry** and **Customers**. You
cannot turn on a module while a module it depends on is off, and you cannot turn
off a module while something that depends on it is still on — the system tells
you which one to change first.

If you need a feature you are not licensed for, contact Compass to add it to your
licence; it then becomes available to turn on.

## Settings

Settings are **layered**, so you set a value once at the broadest level and
override it only where it differs:

1. **Platform default** — the sensible default shipped with the module.
2. **Business (tenant)** — your whole business.
3. **Location** — one shop/branch.
4. **Terminal** — one till or device.

The most specific level wins. For example, cash rounding can be set for the whole
business and overridden at a single busy counter. Every setting is checked
against the module's rules, so an invalid value (for example a negative
near-expiry window) is refused with a clear message.

## Service period

Your licence includes a **service period** (3 months free from purchase,
extended by support renewals). When it lapses, the back office shows a reminder
banner and paid support and feature updates pause — **but selling, sync and data
export are never blocked.** Your shop keeps trading. See the support manual,
"Licences and renewals".
