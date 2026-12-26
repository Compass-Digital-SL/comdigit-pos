import type { ListLocationsResponse, Transfer, TransferLine } from "@comdigit/contracts";
import { apiGet } from "../../../../../../lib/api";
import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

/** Format a milli quantity (thousandths) as a short decimal string. */
function fmtQty(milli: number): string {
  const neg = milli < 0;
  const abs = Math.abs(milli);
  const whole = Math.trunc(abs / 1000);
  const frac = String(abs % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

/**
 * The printable transfer note (T19). An A4-styled HTML document the browser prints
 * to PDF. Binary/device printing moves to the printing engine in T26 (R1 printing =
 * HTML print preview — ADR-0013-A1). Rendered server-side from the API so the page
 * carries no client data fetching.
 */
export default async function TransferNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { transfer, lines } = await apiGet<{ transfer: Transfer; lines: TransferLine[] }>(
    `/inventory/transfers/${id}`,
  );
  const { locations } = await apiGet<ListLocationsResponse>("/tenancy/locations");
  const nameOf = (lid: string) => locations.find((l) => l.id === lid)?.name ?? lid;

  return (
    <div className="mx-auto max-w-[210mm] bg-white p-8 text-black print:p-0">
      <div className="mb-6 flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Transfer note</h1>
          <p className="text-sm text-neutral-600">{transfer.reference ?? transfer.id}</p>
        </div>
        <PrintButton />
      </div>

      <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-1 text-sm">
        <div className="flex justify-between border-b border-neutral-200 py-1">
          <dt className="text-neutral-600">From</dt>
          <dd className="font-medium">{nameOf(transfer.fromLocationId)}</dd>
        </div>
        <div className="flex justify-between border-b border-neutral-200 py-1">
          <dt className="text-neutral-600">To</dt>
          <dd className="font-medium">{nameOf(transfer.toLocationId)}</dd>
        </div>
        <div className="flex justify-between border-b border-neutral-200 py-1">
          <dt className="text-neutral-600">Status</dt>
          <dd className="font-medium">{transfer.status}</dd>
        </div>
        <div className="flex justify-between border-b border-neutral-200 py-1">
          <dt className="text-neutral-600">Sent</dt>
          <dd className="font-medium">
            {transfer.sentAt ? new Date(transfer.sentAt).toLocaleString() : "—"}
          </dd>
        </div>
      </dl>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b-2 border-neutral-800 text-left">
            <th className="py-2">#</th>
            <th className="py-2">Variant</th>
            <th className="py-2 text-right">Dispatched</th>
            <th className="py-2 text-right">Received</th>
            <th className="py-2">Discrepancy</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id} className="border-b border-neutral-200">
              <td className="py-1.5">{i + 1}</td>
              <td className="py-1.5 font-mono text-xs">{l.variantId}</td>
              <td className="py-1.5 text-right tabular-nums">{fmtQty(l.qtyMilli)}</td>
              <td className="py-1.5 text-right tabular-nums">{fmtQty(l.receivedQtyMilli)}</td>
              <td className="py-1.5 text-xs">{l.discrepancyReason ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-16 flex justify-between text-sm">
        <div className="w-48 border-t border-neutral-400 pt-1 text-center text-neutral-600">
          Dispatched by
        </div>
        <div className="w-48 border-t border-neutral-400 pt-1 text-center text-neutral-600">
          Received by
        </div>
      </div>
    </div>
  );
}
