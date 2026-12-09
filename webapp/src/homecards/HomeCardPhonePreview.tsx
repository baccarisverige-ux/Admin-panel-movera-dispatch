import { previewOf, type HomeCard, type Lang } from "./model.ts";

/** "Rider sees": the card as drawn in the rider app's Plan ahead slot (title + pill button left, 3:4 picture right). */
export function HomeCardPhonePreview({ cards, lang, bars, label, picture }: { cards: Array<Pick<HomeCard, "kind" | "title" | "button" | "colour" | "imageUrl" | "alt">>; lang: Lang; bars: boolean; label: string; picture?: string }) {
  const first = cards[0];
  if (!first) return null;
  const p = previewOf(first, lang);
  const img = picture ?? p.imageUrl;
  return (
    <section aria-label={label} style={{ border: "1px solid #E3E6EB", borderRadius: 12, padding: 16, background: "#F8F9FB" }}>
      <div style={{ color: "#5B6470", marginBottom: 12 }}>{label}</div>
      <div style={{ width: 236, margin: "0 auto" }}>
        {bars && (
          <div data-testid="story-bars" style={{ display: "flex", gap: 4, marginBottom: 8 }}>
            {cards.map((_, i) => <span key={i} style={{ flex: 1, height: 3, borderRadius: 2, background: i === 0 ? "#111" : "#D0D4DA" }} />)}
          </div>
        )}
        <div data-testid="phone-card" style={{ display: "flex", height: 70, borderRadius: 20, overflow: "hidden", background: p.colour, color: p.ink }}>
          <div style={{ flex: "0 0 58%", padding: "8px 10px", display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <strong style={{ fontSize: 12, lineHeight: 1.25, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{p.title}</strong>
            <span style={{ alignSelf: "flex-start", background: "#fff", color: "#111", borderRadius: 999, padding: "1px 10px", fontSize: 10 }}>{p.button}</span>
          </div>
          <div style={{ flex: 1, background: img ? `center / cover no-repeat url(${img})` : "#7893B0" }} role={img ? "img" : undefined} aria-label={img ? p.alt : undefined} />
        </div>
      </div>
    </section>
  );
}
