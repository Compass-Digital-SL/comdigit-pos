"use client";

import { useParams } from "next/navigation";
import { ProductEditor } from "../../_components/product-editor";

export default function EditProductPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : null;
  return <ProductEditor productId={id} />;
}
