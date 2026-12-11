"use client";

import { useCallback, useEffect, useRef } from "react";
import { animate } from "framer-motion";
import { usePathname } from "next/navigation";
import { usePrefersReducedMotion } from "@/components/layout/RouteTransitionProvider";
import { useLocale } from "@/lib/i18n";

/**
 * # Volver arriba — estático, al final de la página, solo en mobile (R6/F5)
 *
 * R2/F12.3 lo pidió («estaría bueno que las páginas en mobile tengan el botón
 * back to top», `docs/archivo/mockups/r2-mob-05.jpg`) y hasta R5 fue un botón
 * **flotante**: fijo abajo a la derecha, con umbral de aparición y con un
 * corrimiento que lo levantaba para no pisar el footer. En la revisión en
 * teléfono de R6 las clientas dijeron que «se mueve medio raro»
 * (`docs/archivo/mockups/r6-mob-02-back-to-top.jpg`) y ofrecieron dos salidas:
 * estático al final de todo, o fijo pero quieto. Se eligió la primera, porque la
 * segunda volvería a quedar sobre los links del footer —el defecto que R3.1
 * arregló con el corrimiento—.
 *
 * Ahora es un elemento común, **en el flujo, entre el contenido y el footer**,
 * alineado a la derecha. No hay `position: fixed`, ni `requestAnimationFrame`,
 * ni umbral, ni corrimiento: se fueron `EDGE_GAP`, `APPEAR_AFTER_VIEWPORTS`, el
 * `translateY` que seguía al footer y la lógica de visibilidad.
 *
 * # Dónde existe
 *
 * Solo debajo de `lg` (`lg:hidden`) y solo en `/services`, `/team`, `/work` y
 * `/work/[slug]`. Las demás rutas no lo llevan: `/` y `/contact/success` entran
 * en una pantalla, y `/contact` y `/fun-gallery` no fueron parte del pedido.
 *
 * # El sumidero de scroll
 *
 * `window.scrollTo` con un resorte, para todas las rutas, con o sin Lenis. Lenis
 * en reposo no escribe scroll y su `onNativeScroll` resincroniza
 * `animatedScroll = targetScroll = actualScroll` en cada evento ajeno, así que
 * se deja arrastrar y queda coherente (medido en el banco: `animatedScroll` 0 al
 * llegar). Llamar a `lenis.scrollTo` desde un `onUpdate` reiniciaría su propia
 * animación sesenta veces por segundo. Los tres listeners de abajo son los de
 * `ServicesSidebar`: el primer gesto de la persona suelta el viaje.
 */

/** Duración del viaje. Es la del salto del sidebar de Services, no un número nuevo. */
const TRIP_VISUAL_DURATION = 0.7;
const TRIP_BOUNCE = 0;

/** Las mismas teclas que ya interrumpen el salto de Services. */
const SCROLL_KEYS: ReadonlySet<string> = new Set([
  " ",
  "PageDown",
  "PageUp",
  "ArrowDown",
  "ArrowUp",
  "Home",
  "End",
]);

/** Las rutas con botón: las tres listas enteras y el detalle de proyecto por prefijo. */
function hasBackToTop(pathname: string): boolean {
  return (
    pathname === "/services" ||
    pathname === "/team" ||
    pathname === "/work" ||
    pathname.startsWith("/work/")
  );
}

export default function BackToTop() {
  const { t } = useLocale();
  const pathname = usePathname();
  const reduceMotion = usePrefersReducedMotion();
  /** Detiene el viaje en curso y da de baja sus listeners. Idempotente. */
  const stopRef = useRef<(() => void) | null>(null);

  /*
    El viaje se suelta en el desmontaje además de al terminar y al primer gesto.
    Son las tres liberaciones que §7.4 declara obligatorias para cualquier lock:
    sin la del desmontaje, navegar a mitad de camino dejaría un `animate` vivo
    escribiendo `scrollTo` sobre la página siguiente.
  */
  useEffect(() => () => stopRef.current?.(), []);

  const goTop = useCallback(() => {
    stopRef.current?.();

    if (reduceMotion) {
      window.scrollTo(0, 0);
      return;
    }

    const stop = () => {
      controls.stop();
      window.removeEventListener("wheel", interrupt);
      window.removeEventListener("touchstart", interrupt);
      window.removeEventListener("keydown", interruptByKey);
      stopRef.current = null;
    };
    const interrupt = () => stop();
    const interruptByKey = (event: KeyboardEvent) => {
      if (SCROLL_KEYS.has(event.key)) stop();
    };

    const controls = animate(window.scrollY, 0, {
      type: "spring",
      visualDuration: TRIP_VISUAL_DURATION,
      bounce: TRIP_BOUNCE,
      onUpdate: (value) => window.scrollTo(0, value),
      onComplete: () => stop(),
    });

    window.addEventListener("wheel", interrupt, { passive: true });
    window.addEventListener("touchstart", interrupt, { passive: true });
    window.addEventListener("keydown", interruptByKey);

    stopRef.current = stop;
  }, [reduceMotion]);

  if (!hasBackToTop(pathname)) return null;

  return (
    /*
      Una fila común, con el mismo gutter de 24 / 48 px que el contenido y el
      botón pegado a la derecha. La caja es de 44 px de alto como mínimo, que es
      el piso de área táctil de §2b.
    */
    <div className="flex justify-end px-6 pb-8 pt-4 md:px-12 lg:hidden">
      <button
        data-back-to-top
        type="button"
        onClick={goTop}
        className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 border border-off-black bg-off-white px-3 font-body text-[13px] uppercase leading-none tracking-normal text-off-black"
      >
        <span aria-hidden="true">&uarr;</span>
        {t.nav.backToTop}
      </button>
    </div>
  );
}
