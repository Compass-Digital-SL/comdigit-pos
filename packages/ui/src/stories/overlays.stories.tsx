import type { Story } from "@ladle/react";
import { Button } from "../components/button.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../components/dialog.js";
import { ToastProvider, useToast } from "../components/toast.js";

export default { title: "Overlays / Dialog & Toast" };

export const ConfirmDialog: Story = () => (
  <Dialog>
    <DialogTrigger asChild>
      <Button variant="danger">Delete item</Button>
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>Delete this item?</DialogTitle>
        <DialogDescription>This can be reversed from the audit log.</DialogDescription>
      </DialogHeader>
      <DialogFooter>
        <Button variant="outline">Cancel</Button>
        <Button variant="danger">Delete</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

function ToastButtons() {
  const { toast } = useToast();
  return (
    <div className="flex gap-3">
      <Button onClick={() => toast({ title: "Saved", variant: "success" })}>Success</Button>
      <Button
        variant="danger"
        onClick={() => toast({ title: "Something went wrong", variant: "danger" })}
      >
        Error
      </Button>
    </div>
  );
}

export const Toasts: Story = () => (
  <ToastProvider>
    <ToastButtons />
  </ToastProvider>
);
