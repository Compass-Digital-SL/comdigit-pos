import type { Story } from "@ladle/react";
import { useState } from "react";
import { CameraScanner } from "../scanner/camera-scanner.js";

export default { title: "Scanner / CameraScanner" };

/** Requires a camera and a secure context (localhost/https). Tap "Start scanning". */
export const Continuous: Story = () => {
  const [last, setLast] = useState<string>("");
  return (
    <div className="max-w-sm">
      <CameraScanner onResult={(r) => setLast(`${r.format}: ${r.rawValue}`)} />
      <p className="mt-2 text-sm text-muted-foreground">Last: {last || "—"}</p>
    </div>
  );
};
