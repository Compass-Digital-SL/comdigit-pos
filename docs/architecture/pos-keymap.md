# Desktop POS keymap (default)

Every desktop POS action is reachable by keyboard and registered in the **keymap registry** (T21). Customers can remap keys per terminal or per tenant (settings). Programmable POS keyboards are mapped through the same registry, because they send key codes or key sequences. `F1` always shows the live keymap overlay.

## Selling screen
| Key | Action | Permission |
|---|---|---|
| (typing / scan) | Scan/search box always has focus | — |
| `Enter` | Add the highlighted result / confirm | — |
| `Esc` | Back / close dialog / clear search | — |
| `↑` `↓` | Move through cart lines or results | — |
| `+` / `-` | Increase / decrease qty of the selected line | — |
| `3*` then scan | Add with quantity 3 (decimals allowed: `1.5*`) | — |
| `F1` | Help / keymap overlay | — |
| `F2` | Attach customer (search by phone) | — |
| `F3` | Change quantity of the selected line | — |
| `F4` | Price override on the selected line | `price.override` (else manager override) |
| `F5` | Line discount | `discount.line` (limits) |
| `F6` | Hold / recall sale | — |
| `F7` | Return (by receipt scan or blind) | `sales.refund` |
| `F8` | Price check (no sale) | — |
| `F9` | Void selected line | `sales.void_line` |
| `F10` | Order discount | `discount.order` (limits) |
| `F11` | Reverse a completed sale | `sales.reverse` |
| `F12` | Pay | — |
| `Ctrl+K` | Command palette (all actions searchable) | — |
| `Ctrl+L` | Lock terminal (PIN to unlock) | — |
| `Ctrl+D` | Open drawer (no-sale) | `cash.no_sale` |
| `Ctrl+P` | Reprint last receipt | `sales.reprint` |
| `Ctrl+Shift+V` | Void the whole sale (before payment) | `sales.void` |
| `Alt+S` | Shift menu (paid in/out, X report, close) | `shift.*` |

## Pay screen
| Key | Action |
|---|---|
| `C` | Cash tender (type the amount, `Enter`) |
| `K` | Card tender (amount, approval code, last 4) |
| `Q` | QR payment (LankaQR / bank QR reference) |
| `B` | Bank transfer (reference) |
| `A` | On account (customer credit) |
| `L` | Loyalty points |
| `X` | Exact amount for the selected tender |
| `Backspace` | Remove the last tender |
| `Enter` | Complete when fully paid → print/receipt choice |
| `Esc` | Back to the sale (blocked if a card tender is recorded; ADR-0011) |

## Rules
- Shortcuts are shown as hints on buttons. Every hint comes from the registry, so it is always accurate after remapping.
- No action is mouse-only. Playwright keyboard-only E2E (T44) proves the full sale, return, reversal and shift close flows.
- Conflicts in the registry fail at build time. A remap that conflicts is refused in the UI.
