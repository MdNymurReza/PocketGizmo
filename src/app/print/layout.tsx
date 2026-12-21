import type { Metadata } from "next";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style>{`html, body { background: #f1f1f4 } @media print { html, body { background: #fff !important } }`}</style>
      {children}
    </>
  );
}
