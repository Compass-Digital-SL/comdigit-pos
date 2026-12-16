"use client";

import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import {
  Button,
  type ColumnDef,
  DataTable,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  type FieldValues,
  Form,
  type UseFormReturn,
  useRegisterCommand,
  useToast,
  useZodForm,
} from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useState } from "react";
import type { z } from "zod";
import { fieldErrors, problemMessage } from "../../../../lib/problem";

export interface ResourceManagerProps<Row, Schema extends z.ZodType<unknown, FieldValues>> {
  /** Short id for hotkeys/commands, e.g. "brand". */
  resourceId: string;
  title: string;
  /** API path to list the rows (GET). */
  listPath: string;
  /** Pull the row array out of the list response. */
  selectRows: (data: unknown) => Row[];
  columns: ColumnDef<Row, unknown>[];
  rowId: (row: Row) => string;
  rowIsArchived: (row: Row) => boolean;
  /** API path to create a row (POST). */
  createPath: string;
  /** Path template for one row, with an `{id}` slot (used for PATCH and archive). */
  itemPath: string;
  /** Archive a row; omitted = no archive action. DELETE on `itemPath`, or POST on `archivePath`. */
  archive?: { method: "POST" | "DELETE"; path: string };
  schema: Schema;
  /** Form defaults for a new row, or when editing an existing one. */
  defaults: (row: Row | null) => z.input<Schema>;
  /** Render the form fields; receives the bound form. */
  renderFields: (form: UseFormReturn<z.input<Schema>, unknown, z.output<Schema>>) => ReactNode;
  /** Transform validated values before sending (optional). */
  toBody?: (values: z.output<Schema>) => unknown;
}

/**
 * A list + create/edit dialog + archive for a simple catalog master-data
 * resource (brands, units, tax classes, price levels, …). Keyboard-first: `N`
 * opens the create dialog (also a `Ctrl+K` command), and rows are keyboard
 * navigable. API validation errors (problem+json) are shown inline on the
 * matching field.
 */
export function ResourceManager<Row, Schema extends z.ZodType<unknown, FieldValues>>(
  props: ResourceManagerProps<Row, Schema>,
) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);

  const list = useApiQuery({ path: props.listPath });
  const rows = list.data ? props.selectRows(list.data) : [];

  const invalidate = useCallback(() => {
    void qc.invalidateQueries({ queryKey: [props.listPath] });
  }, [qc, props.listPath]);

  const openNew = useCallback(() => {
    setEditing(null);
    setOpen(true);
  }, []);
  const openEdit = useCallback((row: Row) => {
    setEditing(row);
    setOpen(true);
  }, []);

  useRegisterCommand(
    {
      id: `catalog.${props.resourceId}.new`,
      label: `${t("catalog.common.new")}: ${props.title}`,
      group: "Catalog",
      keywords: ["new", "add", props.resourceId],
      hotkey: "n",
      run: openNew,
    },
    [props.resourceId, props.title, openNew, t],
  );

  const archiveMutation = useApiMutation({
    method: props.archive?.method ?? "DELETE",
    path: props.archive?.path ?? props.itemPath,
  });

  const onArchive = useCallback(
    (row: Row) => {
      const id = props.rowId(row);
      const body = props.archive?.method === "POST" ? {} : undefined;
      archiveMutation.mutate(
        { params: { id }, ...(body !== undefined ? { body } : {}) },
        {
          onSuccess: () => {
            invalidate();
            toast({ description: t("catalog.common.archivedToast") });
          },
          onError: (error) =>
            toast({
              variant: "danger",
              description: problemMessage(error, t("admin.error.generic")),
            }),
        },
      );
    },
    [archiveMutation, invalidate, props, t, toast],
  );

  const columnsWithActions: ColumnDef<Row, unknown>[] = [
    ...props.columns,
    {
      id: "actions",
      header: () => t("catalog.common.actions"),
      cell: ({ row }) => (
        <RowActions
          archived={props.rowIsArchived(row.original)}
          onEdit={() => openEdit(row.original)}
          {...(props.archive ? { onArchive: () => onArchive(row.original) } : {})}
          editLabel={t("catalog.common.edit")}
          archiveLabel={t("catalog.common.archive")}
          archivedLabel={t("catalog.common.archived")}
        />
      ),
    },
  ];

  return (
    <section>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{props.title}</h2>
        <Button type="button" onClick={openNew} data-testid={`new-${props.resourceId}`}>
          {t("catalog.common.new")}
        </Button>
      </div>

      <DataTable
        columns={columnsWithActions}
        data={rows}
        isLoading={list.isLoading}
        virtualized={false}
        emptyMessage={t("ui.table.empty")}
        onRowActivate={openEdit}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editing ? t("catalog.common.edit") : t("catalog.common.new")} — {props.title}
            </DialogTitle>
          </DialogHeader>
          {open && (
            <ResourceForm
              {...props}
              editing={editing}
              onDone={() => {
                setOpen(false);
                invalidate();
                toast({ description: t("catalog.common.saved") });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function RowActions({
  archived,
  onEdit,
  onArchive,
  editLabel,
  archiveLabel,
  archivedLabel,
}: {
  archived: boolean;
  onEdit: () => void;
  onArchive?: () => void;
  editLabel: string;
  archiveLabel: string;
  archivedLabel: string;
}) {
  return (
    <div className="flex items-center justify-end gap-2">
      {archived && <span className="text-xs text-muted-foreground">{archivedLabel}</span>}
      <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
        {editLabel}
      </Button>
      {onArchive && !archived && (
        <Button type="button" variant="ghost" size="sm" onClick={onArchive}>
          {archiveLabel}
        </Button>
      )}
    </div>
  );
}

function ResourceForm<Row, Schema extends z.ZodType<unknown, FieldValues>>({
  schema,
  defaults,
  renderFields,
  createPath,
  itemPath,
  rowId,
  toBody,
  editing,
  onDone,
}: ResourceManagerProps<Row, Schema> & { editing: Row | null; onDone: () => void }) {
  const t = useTranslations();
  const { toast } = useToast();
  // The generic default values are a full value of the schema's input type; the
  // react-hook-form `DefaultValues` wrapper can't be expressed generically here.
  const form = useZodForm(schema, {
    defaultValues: defaults(editing) as never,
  });
  const create = useApiMutation({ method: "POST", path: createPath });
  const update = useApiMutation({ method: "PATCH", path: itemPath });

  const onSubmit = form.handleSubmit((values) => {
    const body = toBody ? toBody(values as z.output<Schema>) : values;
    if (editing) {
      update.mutate({ params: { id: rowId(editing) }, body }, { onSuccess: onDone, onError });
    } else {
      create.mutate({ body }, { onSuccess: onDone, onError });
    }
  });

  function onError(error: unknown) {
    const fields = fieldErrors(error);
    for (const [field, message] of Object.entries(fields)) {
      form.setError(field as never, { message });
    }
    if (Object.keys(fields).length === 0) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    }
  }

  const pending = create.isPending || update.isPending;

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="space-y-4">
        {renderFields(form)}
        <DialogFooter>
          <Button type="submit" disabled={pending}>
            {pending ? t("catalog.common.saving") : t("catalog.common.save")}
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
