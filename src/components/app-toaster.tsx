"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";

/** Toasts sit at the top on phones (clear of the chat button and the thumb) and bottom-right on larger screens. */
export function AppToaster() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return <Toaster position={phone ? "top-center" : "bottom-right"} closeButton={!phone} toastOptions={{ className: "font-sans" }} />;
}
