"use client";

import type {
  InvitationSummary,
  InviteUserBody,
  ListInvitationsResponse,
  ListLocationsResponse,
  ListRolesResponse,
  ListUsersResponse,
  RoleGrant,
  UserSummary,
} from "@comdigit/contracts";
import { ApiError } from "@comdigit/sdk";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  useToast,
} from "@comdigit/ui";
import { useTranslations } from "next-intl";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useId,
  useState,
} from "react";
import {
  toggleRole,
  toggleRoleLocation,
  toRoleGrants,
  toRoleSelection,
} from "../../../../lib/role-grants";

const USERS_KEY = ["/users", {}, {}] as const;
const INVITES_KEY = ["/invitations", {}, {}] as const;

/**
 * Users administration (T12): the staff list with per-user actions (edit roles
 * and location scope, deactivate / reactivate, reset 2FA, set POS PIN) and the
 * pending-invitation list (invite, resend, cancel). Role assignment is
 * escalation-guarded in the API — the caller may only grant roles whose
 * permissions they already hold — so a rejected grant surfaces as a toast here.
 */
export function UsersClient() {
  const t = useTranslations("admin");
  const users = useApiQuery<ListUsersResponse>({ path: "/users" });
  const invites = useApiQuery<ListInvitationsResponse>({ path: "/invitations" });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      <section aria-labelledby="users-heading" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h1 id="users-heading" className="text-2xl font-semibold">
            {t("users.title")}
          </h1>
          <InviteDialog />
        </div>
        <UsersTable users={users.data?.users ?? []} loading={users.isLoading} />
      </section>

      <section aria-labelledby="invites-heading" className="flex flex-col gap-4">
        <h2 id="invites-heading" className="text-lg font-semibold">
          {t("users.invites.title")}
        </h2>
        <InvitesTable
          invitations={(invites.data?.invitations ?? []).filter((i) => i.status === "pending")}
          loading={invites.isLoading}
        />
      </section>
    </div>
  );
}

// --- Users table -----------------------------------------------------------

function UsersTable({ users, loading }: { users: UserSummary[]; loading: boolean }) {
  const t = useTranslations("admin");
  if (loading) return <p className="text-muted-foreground">{t("loading")}</p>;
  if (users.length === 0) return <Empty text={t("users.empty")} />;

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[40rem] border-collapse text-sm">
        <thead className="bg-muted text-left text-muted-foreground">
          <tr>
            <Th>{t("users.col.name")}</Th>
            <Th>{t("users.col.roles")}</Th>
            <Th>{t("users.col.status")}</Th>
            <Th>{t("users.col.twofa")}</Th>
            <Th>{t("users.col.actions")}</Th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} className="border-t border-border align-top">
              <td className="px-3 py-2">
                <div className="font-medium">{user.name ?? user.email}</div>
                <div className="text-xs text-muted-foreground">{user.email}</div>
              </td>
              <td className="px-3 py-2">
                {user.roles.length === 0 ? "—" : user.roles.map((r) => r.roleName).join(", ")}
              </td>
              <td className="px-3 py-2">
                <StatusBadge status={user.status} />
              </td>
              <td className="px-3 py-2">
                {user.twoFactorEnabled ? t("users.twofa.on") : t("users.twofa.off")}
              </td>
              <td className="px-3 py-2">
                <UserActions user={user} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserActions({ user }: { user: UserSummary }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: USERS_KEY });

  const status = useApiMutation<
    UserSummary,
    { params: { userId: string }; body: { status: "active" | "revoked" } }
  >(
    { method: "POST", path: "/users/{userId}/status" },
    {
      onSuccess: invalidate,
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );
  const reset2fa = useApiMutation<{ ok: boolean }, { params: { userId: string } }>(
    { method: "POST", path: "/users/{userId}/reset-2fa" },
    {
      onSuccess: () => {
        invalidate();
        toast.toast({ variant: "success", title: t("users.twofa.reset.done") });
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  const deactivating = user.status !== "revoked";

  return (
    <div className="flex flex-wrap gap-2">
      <EditRolesDialog user={user} />
      <SetPinDialog user={user} />
      {user.twoFactorEnabled && (
        <Button
          variant="outline"
          size="sm"
          disabled={reset2fa.isPending}
          onClick={() => reset2fa.mutate({ params: { userId: user.id } })}
        >
          {t("users.twofa.reset")}
        </Button>
      )}
      <Button
        variant={deactivating ? "danger" : "outline"}
        size="sm"
        disabled={status.isPending}
        onClick={() =>
          status.mutate({
            params: { userId: user.id },
            body: { status: deactivating ? "revoked" : "active" },
          })
        }
      >
        {deactivating ? t("users.deactivate") : t("users.reactivate")}
      </Button>
    </div>
  );
}

// --- Invite ----------------------------------------------------------------

function InviteDialog() {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [roleId, setRoleId] = useState("");
  const [locationIds, setLocationIds] = useState<string[]>([]);

  const roles = useApiQuery<ListRolesResponse>({ path: "/roles" }, { enabled: open });
  const locations = useApiQuery<ListLocationsResponse>(
    { path: "/tenancy/locations" },
    { enabled: open },
  );

  const invite = useApiMutation<InvitationSummary, { body: InviteUserBody }>(
    { method: "POST", path: "/users/invite" },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: INVITES_KEY });
        toast.toast({ variant: "success", title: t("users.invite.done") });
        setOpen(false);
        setEmail("");
        setName("");
        setRoleId("");
        setLocationIds([]);
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!roleId) return;
    invite.mutate({
      body: {
        email,
        roleId,
        ...(name ? { name } : {}),
        ...(locationIds.length > 0 ? { locationIds } : {}),
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" onClick={() => setOpen(true)}>
        {t("users.invite.button")}
      </Button>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t("users.invite.title")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" aria-busy={invite.isPending}>
          <Field label={t("users.invite.email")}>
            <Input
              type="email"
              required
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t("users.invite.name")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("users.invite.role")}>
            <NativeSelect
              required
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
              disabled={roles.isLoading || roles.isError}
            >
              <option value="" disabled>
                {roles.isError ? t("users.invite.rolesError") : t("users.invite.rolePlaceholder")}
              </option>
              {(roles.data?.roles ?? []).map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("users.invite.locations")} hint={t("users.invite.locationsHint")}>
            <div className="flex flex-col gap-1">
              {(locations.data?.locations ?? []).map((location) => (
                <label key={location.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={locationIds.includes(location.id)}
                    onChange={(e) =>
                      setLocationIds((prev) =>
                        e.target.checked
                          ? [...prev, location.id]
                          : prev.filter((id) => id !== location.id),
                      )
                    }
                  />
                  {location.code} — {location.name}
                </label>
              ))}
            </div>
          </Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={invite.isPending || !roleId}>
              {invite.isPending ? t("loading") : t("users.invite.send")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// --- Edit roles ------------------------------------------------------------

function EditRolesDialog({ user }: { user: UserSummary }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState(() => toRoleSelection(user.roles));

  const roles = useApiQuery<ListRolesResponse>({ path: "/roles" }, { enabled: open });
  const locations = useApiQuery<ListLocationsResponse>(
    { path: "/tenancy/locations" },
    { enabled: open },
  );
  const grants = toRoleGrants(selection);
  const save = useApiMutation<
    UserSummary,
    { params: { userId: string }; body: { roles: RoleGrant[] } }
  >(
    { method: "PUT", path: "/users/{userId}/roles" },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: USERS_KEY });
        toast.toast({ variant: "success", title: t("users.roles.done") });
        setOpen(false);
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  // Start from the saved roles each time, not from ticks left by a cancelled edit.
  const start = () => {
    setSelection(toRoleSelection(user.roles));
    setOpen(true);
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={start}>
        {t("users.roles.edit")}
      </Button>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t("users.roles.title", { name: user.name ?? user.email })}</DialogTitle>
        </DialogHeader>
        <div className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
          {roles.isLoading && <p className="text-muted-foreground">{t("loading")}</p>}
          {roles.isError && <p className="text-danger">{t("users.invite.rolesError")}</p>}
          {(roles.data?.roles ?? []).map((role) => (
            <div key={role.id} className="flex flex-col gap-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={selection.has(role.id)}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setSelection((prev) => toggleRole(prev, role.id, on));
                  }}
                />
                {role.name}
              </label>
              <RoleLocations
                roleName={role.name}
                selected={selection.get(role.id)}
                locations={locations.data?.locations ?? []}
                onToggle={(locationId, on) =>
                  setSelection((prev) => toggleRoleLocation(prev, role.id, locationId, on))
                }
              />
            </div>
          ))}
        </div>
        {!grants && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("users.roles.chooseLocation")}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            {t("cancel")}
          </Button>
          <Button
            disabled={save.isPending || !grants}
            onClick={() => {
              if (grants) save.mutate({ params: { userId: user.id }, body: { roles: grants } });
            }}
          >
            {save.isPending ? t("loading") : t("save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Where one ticked role applies: every location, or the ticked ones. */
function RoleLocations({
  roleName,
  selected,
  locations,
  onToggle,
}: {
  roleName: string;
  selected: ReadonlySet<string | null> | undefined;
  locations: ListLocationsResponse["locations"];
  onToggle: (locationId: string | null, on: boolean) => void;
}) {
  const t = useTranslations("admin");
  if (!selected) return null;
  const everywhere = selected.has(null);
  // Keep a grant at a location this admin cannot list visible, not silently lost.
  const known = new Set(locations.map((l) => l.id));
  const hidden = [...selected].filter((id): id is string => id !== null && !known.has(id));
  const options = [
    ...locations.map((l) => ({ id: l.id, label: `${l.code} — ${l.name}` })),
    ...hidden.map((id) => ({ id, label: t("users.roles.otherLocation") })),
  ];

  return (
    <fieldset className="ml-6 flex flex-col gap-1">
      <legend className="sr-only">{t("users.roles.where", { role: roleName })}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={everywhere}
          onChange={(e) => onToggle(null, e.target.checked)}
        />
        {t("users.roles.everywhere")}
      </label>
      {!everywhere &&
        options.map((option) => (
          <label key={option.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.has(option.id)}
              onChange={(e) => onToggle(option.id, e.target.checked)}
            />
            {option.label}
          </label>
        ))}
    </fieldset>
  );
}

// --- Set PIN ---------------------------------------------------------------

function SetPinDialog({ user }: { user: UserSummary }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const valid = /^\d{4,6}$/u.test(pin);

  const save = useApiMutation<
    { ok: boolean },
    { params: { userId: string }; body: { pin: string } }
  >(
    { method: "POST", path: "/users/{userId}/pin" },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: USERS_KEY });
        toast.toast({ variant: "success", title: t("users.pin.done") });
        setOpen(false);
        setPin("");
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {user.hasActivePin ? t("users.pin.reset") : t("users.pin.set")}
      </Button>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t("users.pin.title", { name: user.name ?? user.email })}</DialogTitle>
        </DialogHeader>
        <Field label={t("users.pin.label")} hint={t("users.pin.hint")}>
          <Input
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/gu, "").slice(0, 6))}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            {t("cancel")}
          </Button>
          <Button
            disabled={!valid || save.isPending}
            onClick={() => save.mutate({ params: { userId: user.id }, body: { pin } })}
          >
            {save.isPending ? t("loading") : t("save")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// --- Invitations table -----------------------------------------------------

function InvitesTable({
  invitations,
  loading,
}: {
  invitations: InvitationSummary[];
  loading: boolean;
}) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: INVITES_KEY });

  const resend = useApiMutation<InvitationSummary, { params: { invitationId: string } }>(
    { method: "POST", path: "/invitations/{invitationId}/resend" },
    {
      onSuccess: () => {
        invalidate();
        toast.toast({ variant: "success", title: t("users.invites.resent") });
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );
  const cancel = useApiMutation<InvitationSummary, { params: { invitationId: string } }>(
    { method: "POST", path: "/invitations/{invitationId}/cancel" },
    {
      onSuccess: invalidate,
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  if (loading) return <p className="text-muted-foreground">{t("loading")}</p>;
  if (invitations.length === 0) return <Empty text={t("users.invites.empty")} />;

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[36rem] border-collapse text-sm">
        <thead className="bg-muted text-left text-muted-foreground">
          <tr>
            <Th>{t("users.invite.email")}</Th>
            <Th>{t("users.invites.expires")}</Th>
            <Th>{t("users.col.actions")}</Th>
          </tr>
        </thead>
        <tbody>
          {invitations.map((invite) => (
            <tr key={invite.id} className="border-t border-border">
              <td className="px-3 py-2">{invite.email}</td>
              <td className="px-3 py-2">{new Date(invite.expiresAt).toLocaleString()}</td>
              <td className="px-3 py-2">
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={resend.isPending}
                    onClick={() => resend.mutate({ params: { invitationId: invite.id } })}
                  >
                    {t("users.invites.resend")}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate({ params: { invitationId: invite.id } })}
                  >
                    {t("users.invites.cancel")}
                  </Button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// --- Small shared bits -----------------------------------------------------

function Th({ children }: { children: ReactNode }) {
  return (
    <th scope="col" className="px-3 py-2 font-medium">
      {children}
    </th>
  );
}

function StatusBadge({ status }: { status: UserSummary["status"] }) {
  const t = useTranslations("admin");
  const tone =
    status === "active"
      ? "bg-success/20 text-foreground"
      : status === "pending"
        ? "bg-warning/20 text-foreground"
        : "bg-danger/20 text-foreground";
  return (
    <span className={`rounded px-2 py-0.5 text-xs ${tone}`}>{t(`users.status.${status}`)}</span>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-muted-foreground">
      {text}
    </p>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  // Associate the label with the single control by injecting its id, so the
  // field is reachable by its label (accessibility + keyboard tests).
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<{ id?: string }>, { id })
    : children;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {control}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

export function NativeSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className="rounded-md border border-input bg-background px-2 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      {...props}
    />
  );
}

function errorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return t("error.generic");
}
