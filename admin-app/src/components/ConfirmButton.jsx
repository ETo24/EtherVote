import { useState } from "react";
import { Modal } from "./ui.jsx";

/** A button that asks for confirmation before running `onConfirm`. */
export default function ConfirmButton({ label, title, message, onConfirm, className = "btn-secondary", danger = false, disabled }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={className} disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={title || label}
        footer={
          <>
            <button className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              className={danger ? "btn-danger" : "btn-primary"}
              onClick={() => {
                setOpen(false);
                onConfirm();
              }}
            >
              Continue to MetaMask
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-700">{message}</p>
      </Modal>
    </>
  );
}
