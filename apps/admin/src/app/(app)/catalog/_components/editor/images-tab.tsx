"use client";

import type { ProductImage } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import { problemMessage } from "../../../../../lib/problem";

const MAX_BYTES = 5 * 1024 * 1024;

/** Read a File into a base64 string (no data: prefix). */
function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/**
 * Product images: upload (sniffed + size-capped server-side), mark primary at
 * upload, delete. A serve/stream endpoint for the stored bytes is a T13
 * follow-up, so tiles show the image metadata rather than a thumbnail.
 */
export function ImagesTab({ productId }: { productId: string }) {
  const t = useTranslations();
  const { toast } = useToast();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);

  const path = "/catalog/product-images";
  const list = useApiQuery<{ images: ProductImage[] }>({ path, query: { productId } });
  const images = list.data?.images ?? [];

  const upload = useApiMutation({ method: "POST", path });
  const remove = useApiMutation({ method: "DELETE", path: "/catalog/product-images/{id}" });

  const invalidate = () => void qc.invalidateQueries({ queryKey: [path] });
  const onError = (error: unknown) =>
    toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });

  async function onFile(file: File) {
    if (file.size > MAX_BYTES) {
      toast({ variant: "danger", description: t("catalog.images.tooLarge") });
      return;
    }
    const dataBase64 = await toBase64(file);
    upload.mutate(
      { body: { productId, dataBase64, isPrimary: images.length === 0 } },
      { onSuccess: invalidate, onError },
    );
  }

  return (
    <div className="space-y-4">
      <ul className="grid grid-cols-2 gap-3 tablet:grid-cols-4">
        {images.map((img: ProductImage) => (
          <li key={img.id} className="rounded-md border border-border p-3 text-xs">
            <div className="mb-2 flex h-20 items-center justify-center rounded bg-muted text-muted-foreground">
              {img.width ?? "?"}×{img.height ?? "?"}
            </div>
            <div className="flex items-center justify-between gap-1">
              {img.isPrimary && (
                <span className="rounded bg-muted px-1.5 py-0.5">
                  {t("catalog.images.primary")}
                </span>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  remove.mutate({ params: { id: img.id } }, { onSuccess: invalidate, onError })
                }
              >
                {t("catalog.common.delete")}
              </Button>
            </div>
          </li>
        ))}
        {images.length === 0 && (
          <li className="col-span-full text-sm text-muted-foreground">
            {t("catalog.images.empty")}
          </li>
        )}
      </ul>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void onFile(file);
          e.target.value = "";
        }}
      />
      <Button type="button" onClick={() => inputRef.current?.click()} disabled={upload.isPending}>
        {t("catalog.images.upload")}
      </Button>
    </div>
  );
}
