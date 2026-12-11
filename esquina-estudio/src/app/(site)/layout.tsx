import type { Viewport } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import PageTransitionShell from "@/components/layout/PageTransitionShell";
import RouteTransitionProvider from "@/components/layout/RouteTransitionProvider";
import SmoothScrollProvider from "@/components/providers/SmoothScrollProvider";
import BackToTop from "@/components/ui/BackToTop";

/**
 * El sitio público tiene una sola paleta y no se adapta al modo oscuro del
 * navegador (R6/F1). Sin esta declaración, el «auto dark mode» de Chrome oscurece
 * los fondos claros y le pone cajas grises a los logos. Va acá y no en el layout
 * raíz porque el Studio de Sanity (`/studio`) tiene su propio tema oscuro. La
 * regla de CSS gemela está en `globals.css` y cuelga de `data-site-scope`.
 */
export const viewport: Viewport = {
  colorScheme: "only light",
};

export default function SiteLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <SmoothScrollProvider>
      <RouteTransitionProvider>
        <Navbar />
        <PageTransitionShell>
          <main data-site-scope className="pt-[var(--header-height)]">{children}</main>
          <Footer />
        </PageTransitionShell>
        {/*
          Fuera de `PageTransitionShell` a propósito: ese árbol baja de opacidad
          entero durante la transición de ruta, y el botón tiene que quedarse
          quieto —igual que el Navbar, que tampoco está adentro—.
        */}
        <BackToTop />
      </RouteTransitionProvider>
    </SmoothScrollProvider>
  );
}
