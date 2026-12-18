"use client";

import { useEffect, useRef } from "react";
import { usePrefersReducedMotion } from "@/components/layout/RouteTransitionProvider";
import ImageLoadIndicator, {
  useImageLoad,
} from "@/components/ui/ImageLoadIndicator";
import { RevealOnScroll } from "@/components/ui/RevealOnScroll";
import { useLocale } from "@/lib/i18n";

const TEAM_REVEAL_DELAY = 0.3;
const TEAM_REVEAL_DURATION = 0.8;
const TEAM_ASIDE_INITIAL_Y = 20;
const TEAM_TEXT_INITIAL_X = 40;
const TEAM_IMAGE_INITIAL_X = 40;
const TEAM_ASIDE_DELAY = TEAM_REVEAL_DELAY - 0.2;
const TEAM_TEXT_DELAY = TEAM_ASIDE_DELAY + TEAM_REVEAL_DURATION - 0.4;
const TEAM_IMAGE_DELAY = TEAM_TEXT_DELAY;

/**
 * Una sección de Team. **Un solo camino de render para las cuatro** (R2/F6; R6/F3 sumó la `01`).
 *
 * Hasta R2 había dos: la `01` estaba escrita a mano dentro de un `id === "01"`
 * —un párrafo con énfasis más la `bio` en un `<p>` suelto— y las otras dos
 * partían un `string` por `\n\n` con `whitespace-pre-line`. De ahí salían los
 * dos defectos que reportó el PDF de mobile y que documenta `i18n/types.ts`: los
 * cortes de escritorio codificados en el copy y el renglón fantasma del `\n\n\n`
 * de `headed`, compensado con un `space-y-0` que solo se aplicaba a la `03`.
 *
 * Ahora el copy llega **ya partido en párrafos** y este componente los renderiza
 * igual en todas, con el mismo `space-y-8`. Lo único que distingue a las dos
 * primeras es que su primer párrafo lleva énfasis intra-línea, y para eso alcanza una
 * prop opcional: no hay una rama por sección.
 */
function TeamSubsection({
  id,
  label,
  lead,
  paragraphs,
  showSlide = false,
}: {
  /** El número de la sección (`01` a `04`); es rótulo, no comportamiento. */
  id: string;
  label: string;
  /**
   * Párrafo con énfasis intra-línea, partido en tres: lo de antes, los nombres
   * y lo de después. Lo llevan la `01` (la marca) y la `02` (los dos nombres). Los espacios de los
   * extremos viven en los strings, así que la puntuación se escribe literal.
   */
  lead?: readonly [string, string, string];
  paragraphs: readonly string[];
  showSlide?: boolean;
}) {
  const { t } = useLocale();
  const teamPhoto = useImageLoad();
  const reduceMotion = usePrefersReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);

  // El hook arranca en `false` (contrato de hidratación), así que el HTML
  // servido lleva `autoPlay`; con la preferencia activa se corta acá, en el
  // primer efecto, y el video queda quieto en su primer cuadro (= el póster).
  // Si la preferencia vuelve a `false`, reanuda.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reduceMotion) {
      video.pause();
      video.currentTime = 0;
    } else {
      void video.play().catch(() => {
        // Autoplay bloqueado por el navegador: queda en el póster.
      });
    }
  }, [reduceMotion]);

  return (
    <section
      data-team-section
      className="grid grid-cols-1 gap-8 md:grid-cols-[235px_minmax(0,1fr)] md:gap-[60px]"
    >
      <RevealOnScroll
        delay={TEAM_ASIDE_DELAY}
        duration={TEAM_REVEAL_DURATION}
        initialY={TEAM_ASIDE_INITIAL_Y}
        className="md:sticky md:top-24 md:self-start"
      >
        <aside className="grid w-full grid-cols-[28px_1fr] gap-5 pt-[6px] font-body text-[17px] uppercase leading-none tracking-wide text-off-black md:w-[246px]">
          <span>{id}</span>
          <span>{label}</span>
        </aside>
      </RevealOnScroll>

      {/*
        `pl-10` es una sangría de escritorio: a 320 se comía 40 de los 272 px
        útiles. Y `max-md:overflow-x-clip` es lo que le da lugar al gesto de
        entrada: `RevealOnScroll` arranca los bloques en `translateX(40px)` y
        eso, medido en F0, era el ÚNICO desborde de página del sitio —16 px en
        las cinco anchuras—. El recorte es local a esta columna y solo debajo
        de `md`, así que no toca el `sticky` del aside (CLAUDE.md §7 prohíbe
        `overflow` recortante en los ancestros de un `sticky`, y de `md` para
        arriba no hay ninguno).
      */}
      <div className="min-w-0 flex-1 max-md:overflow-x-clip md:pl-10">
        <RevealOnScroll
          delay={TEAM_TEXT_DELAY}
          duration={TEAM_REVEAL_DURATION}
          initialX={TEAM_TEXT_INITIAL_X}
          initialY={0}
        >
          <div className="max-w-[1285px] space-y-8 font-body text-[20px] leading-[1.25] text-off-black md:text-[30px]">
            {lead ? (
              <p>
                {lead[0]}
                <strong className="font-medium">{lead[1]}</strong>
                {lead[2]}
              </p>
            ) : null}
            {/*
              `key` por índice y no por texto (§6, contrato 5 del i18n): con el
              texto como clave, cambiar de idioma desmonta y vuelve a montar cada
              `<p>`. Antes de R2 este map usaba el párrafo entero como clave.
            */}
            {paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
          </div>
        </RevealOnScroll>

        {showSlide && (
          <RevealOnScroll
            delay={TEAM_IMAGE_DELAY}
            duration={TEAM_REVEAL_DURATION}
            initialX={TEAM_IMAGE_INITIAL_X}
            initialY={0}
          >
            {/*
              `relative` para que el indicador tenga contra qué posicionarse.
              La caja ya reservaba su lugar con el `bg-gray-brand/20` y el
              alto que le da el `width`/`height` de la imagen, así que el
              anillo cae centrado sobre ese hueco y no mueve nada.
            */}
            <div className="relative mt-12 w-full overflow-hidden bg-gray-brand/20 text-off-black md:mt-24">
              <video
                ref={videoRef}
                src="/projects/team.mp4"
                poster="/projects/team-poster.jpg"
                aria-label={t.team.photoAlt}
                width={1920}
                height={1440}
                autoPlay
                muted
                loop
                playsInline
                preload="metadata"
                className="h-auto w-full"
                onLoadedData={teamPhoto.onLoad}
                onError={teamPhoto.onError}
              />
              <ImageLoadIndicator show={teamPhoto.showIndicator} />
            </div>
          </RevealOnScroll>
        )}
      </div>
    </section>
  );
}

export default function TeamSection() {
  const { t } = useLocale();

  return (
    <main className="mb-16 px-6 pb-16 pt-12 md:mb-32 md:px-12 md:pt-20">
      <div className="space-y-20 md:space-y-32">
        <TeamSubsection
          id="01"
          label={t.team.sections[0]}
          lead={t.team.intro}
          paragraphs={[]}
          showSlide
        />
        <TeamSubsection
          id="02"
          label={t.team.sections[1]}
          lead={t.team.whoWeAre}
          paragraphs={t.team.bio}
        />
        <TeamSubsection
          id="03"
          label={t.team.sections[2]}
          paragraphs={t.team.approach}
        />
        <TeamSubsection
          id="04"
          label={t.team.sections[3]}
          paragraphs={t.team.headed}
        />
      </div>
    </main>
  );
}
