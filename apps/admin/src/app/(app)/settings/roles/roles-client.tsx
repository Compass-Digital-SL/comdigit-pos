"use client";

import type {
  CreateRoleBody,
  ListRolesResponse,
  MyPermissionsResponse,
  RoleSummary,
  UpdateRoleBody,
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
import { useMemo, useState } from "react";
import { ASSIGNABLE_PERMISSION_GROUPS } from "../../../../lib/permissions";
import { Field } from "../users/users-client";

const ROLES_KEY = ["/roles", {}, {}] as const;

/** Percent (0–100) ↔ parts-per-million (100% = 1_000_000) for discount limits. */
const pctToPpm = (pct: number) => Math.round(pct * 10_000);
const ppmToPct = (ppm: number) => Math.round(ppm / 10_000);

/**
 * Role administration (T12): system roles are read-only; custom roles can be
 * created, edited and deleted. The permission picker offers only assignable
 * permissions (packages/modules), and permissions the caller does not hold are
 * disabled — the same privilege-escalation rule the API enforces (a Manager
 * cannot mint a role granting more than they have). Discount limits are entered
 * as a percentage and stored in parts-per-million.
 */
export function RolesClient() {
  const t = useTranslations("admin");
  const roles = useApiQuery<ListRolesResponse>({ path: "/roles" });
  const mine = useApiQuery<MyPermissionsResponse>({ path: "/me/permissions" });

  const held = useMemo(() => {
    if (mine.data?.isPlatformAdmin) return null; // null = holds everything
    return new Set(mine.data?.permissions ?? []);
  }, [mine.data]);

  const list = roles.data?.roles ?? [];

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t("roles.title")}</h1>
        <RoleDialog held={held} />
      </div>
      {roles.isLoading ? (
        <p className="text-muted-foreground">{t("loading")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((role) => (
            <li
              key={role.id}
              className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-medium">
                    {role.name}{" "}
                    <span className="text-xs text-muted-foreground">
                      {role.isSystem ? t("roles.system") : t("roles.custom")}
                    </span>
                  </div>
                  {role.description && (
                    <p className="text-sm text-muted-foreground">{role.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t("roles.permCount", { count: role.permissions.length })} ·{" "}
                    {t("roles.limits", {
                      line: ppmToPct(role.maxLinePpm),
                      order: ppmToPct(role.maxOrderPpm),
                    })}
                  </p>
                </div>
                {!role.isSystem && (
                  <div className="flex gap-2">
                    <RoleDialog role={role} held={held} />
                    <DeleteRoleButton role={role} />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DeleteRoleButton({ role }: { role: RoleSummary }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const del = useApiMutation<{ ok: boolean }, { params: { roleId: string } }>(
    { method: "DELETE", path: "/roles/{roleId}" },
    {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ROLES_KEY }),
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={del.isPending}
      onClick={() => del.mutate({ params: { roleId: role.id } })}
    >
      {t("roles.delete")}
    </Button>
  );
}

function RoleDialog({ role, held }: { role?: RoleSummary; held: Set<string> | null }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const editing = Boolean(role);
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(role?.key ?? "");
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [linePct, setLinePct] = useState(ppmToPct(role?.maxLinePpm ?? 0));
  const [orderPct, setOrderPct] = useState(ppmToPct(role?.maxOrderPpm ?? 0));
  const [permissions, setPermissions] = useState<string[]>(role?.permissions ?? []);

  const onSettled = {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ROLES_KEY });
      toast.toast({ variant: "success", title: t(editing ? "roles.updated" : "roles.created") });
      setOpen(false);
    },
    onError: (e: Error) => toast.toast({ variant: "danger", title: errorText(e, t) }),
  };
  const create = useApiMutation<RoleSummary, { body: CreateRoleBody }>(
    { method: "POST", path: "/roles" },
    onSettled,
  );
  const update = useApiMutation<RoleSummary, { params: { roleId: string }; body: UpdateRoleBody }>(
    { method: "PUT", path: "/roles/{roleId}" },
    onSettled,
  );
  const pending = create.isPending || update.isPending;

  function reset() {
    setKey(role?.key ?? "");
    setName(role?.name ?? "");
    setDescription(role?.description ?? "");
    setLinePct(ppmToPct(role?.maxLinePpm ?? 0));
    setOrderPct(ppmToPct(role?.maxOrderPpm ?? 0));
    setPermissions(role?.permissions ?? []);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const common = {
      name,
      description: description || undefined,
      maxLinePpm: pctToPpm(linePct),
      maxOrderPpm: pctToPpm(orderPct),
      permissions,
    };
    if (editing && role) update.mutate({ params: { roleId: role.id }, body: common });
    else create.mutate({ body: { key, ...common } });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <Button variant={editing ? "outline" : "primary"} size="sm" onClick={() => setOpen(true)}>
        {editing ? t("roles.edit") : t("roles.create")}
      </Button>
      <DialogContent closeLabel={t("close")} className="max-sm:overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? t("roles.edit") : t("roles.create")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="flex flex-col gap-4" aria-busy={pending}>
          {!editing && (
            <Field label={t("roles.key")} hint={t("roles.keyHint")}>
              <Input
                required
                value={key}
                onChange={(e) => setKey(e.target.value.toLowerCase().replace(/[^a-z0-9_]/gu, ""))}
              />
            </Field>
          )}
          <Field label={t("roles.name")}>
            <Input required value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("roles.description")}>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("roles.maxLine")}>
              <Input
                type="number"
                min={0}
                max={100}
                value={linePct}
                onChange={(e) => setLinePct(clampPct(e.target.value))}
              />
            </Field>
            <Field label={t("roles.maxOrder")}>
              <Input
                type="number"
                min={0}
                max={100}
                value={orderPct}
                onChange={(e) => setOrderPct(clampPct(e.target.value))}
              />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="text-sm font-medium">{t("roles.permissions")}</legend>
            {ASSIGNABLE_PERMISSION_GROUPS.map((group) => (
              <div key={group.module} className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase text-muted-foreground">
                  {group.module}
                </span>
                <div className="grid gap-1 tablet:grid-cols-2">
                  {group.permissions.map((permission) => {
                    const denied = held !== null && !held.has(permission.key);
                    return (
                      <label
                        key={permission.key}
                        className={`flex items-center gap-2 text-sm ${denied ? "opacity-50" : ""}`}
                        title={denied ? t("roles.notHeld") : permission.key}
                      >
                        <input
                          type="checkbox"
                          disabled={denied}
                          checked={permissions.includes(permission.key)}
                          onChange={(e) =>
                            setPermissions((prev) =>
                              e.target.checked
                                ? [...prev, permission.key]
                                : prev.filter((p) => p !== permission.key),
                            )
                          }
                        />
                        {permission.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </fieldset>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? t("loading") : t("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function clampPct(raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) return 0;
  return Math.min(100, Math.max(0, n));
}

function errorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return t("error.generic");
}
