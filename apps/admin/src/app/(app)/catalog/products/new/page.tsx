import { ProductEditor } from "../../_components/product-editor";

export const dynamic = "force-dynamic";

export default function NewProductPage() {
  return <ProductEditor productId={null} />;
}
