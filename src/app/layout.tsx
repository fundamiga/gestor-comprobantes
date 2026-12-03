import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "sonner";
import { VisitanteProvider } from "@/lib/visitante-context";

export const metadata: Metadata = {
  title: "Gestor de Comprobantes — Fundamiga",
  description: "Organización de comprobantes contables por período y proveedor",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es">
      <body>
        <VisitanteProvider>{children}</VisitanteProvider>
        <Toaster richColors position="top-right" closeButton />
      </body>
    </html>
  );
}
