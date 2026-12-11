import { tr } from "../../i18n";

/**
 * Owner addition (Home card): the rider's Home with the small tab at the left edge, vertical middle. Tucked: about
 * 32 pt peeks out, tilted 7 degrees. Open: the 120 x 100 pt card (corner radius 26) with the chosen picture inside.
 * `mode` "play" springs out (about 450 ms), holds (about 2 s) and tucks back (350 ms), again and again; people who ask
 * their device for less motion get no animation (the open card, still). The phone is drawn at 2/3 of a 390 pt screen.
 */
export type CardPreviewMode = "play" | "open" | "tucked";
export function CardPhonePreview({ src, alt, mode = "play" }: { src: string | null; alt: string; mode?: CardPreviewMode }) {
  return (
    <figure className="pc-phone" aria-label={tr("Phone preview")}>
      <div className="pc-screen">
        <div className="pc-map" aria-hidden="true" />
        <div className="pc-sheet" aria-hidden="true"><span /><span /><span /></div>
        <div className={`pc-tab ${mode}`} data-testid="home-card-tab">
          {src ? <img src={src} alt={alt} width={80} height={67} /> : <span className="pc-empty">{tr("No card chosen")}</span>}
        </div>
      </div>
      <figcaption className="pf-hint">{tr("The rider's Home: the card opens from the left edge, in the middle.")}</figcaption>
    </figure>
  );
}
