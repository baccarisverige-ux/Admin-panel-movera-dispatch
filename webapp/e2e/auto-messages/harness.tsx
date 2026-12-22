/**
 * Test page for Support > Settings > Automatic messages: the real component and the real styles with the stand-in
 * adapter, because the page is not linked into Settings yet. ?lang=en|sv|fr  &role=super|support  &edit=0
 */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { loadLanguage, setLanguage } from "../../src/i18n/core";
import "../../src/styles/fonts/fonts.css";
import "../../src/styles/tokens.css";
import "../../src/styles/dashboard.css";
import "../../src/styles/dispatch.css";
import "../../src/styles/ops.css";
import "../../src/styles/support.css";
import "../../src/styles/live.css";
import { AutoMessages } from "../../src/support/autoMessages/AutoMessages";
import type { Country } from "../../src/support/autoMessages/model";
import { standInAdapter } from "../../src/support/autoMessages/standIn";

const query = new URLSearchParams(window.location.search);
const language = (query.get("lang") ?? "en") as "en" | "sv" | "fr";
const isSuper = query.get("role") !== "support";
const adapter = standInAdapter({ isSuper });
Object.assign(window, { adapter });

function Page() {
  const [view, setView] = useState("settings");
  const [country, setCountry] = useState<Country>("SE");
  return (
    <main style={{ maxWidth: 900, margin: "0 auto", padding: 16 }}>
      <nav data-testid="harness-nav" style={{ display: "flex", gap: 8, paddingBottom: 12 }}>
        <button onClick={() => setView("tickets")}>Tickets</button>
        <button onClick={() => setView("settings")}>Settings</button>
        <button onClick={() => setCountry("SE")}>SE</button>
        <button onClick={() => setCountry("FR")}>FR</button>
      </nav>
      {view === "settings" ? <AutoMessages country={country} adapter={adapter} adminId="A1" editable={query.get("edit") !== "0"} isSuper={isSuper} /> : <p>Ticket list</p>}
    </main>
  );
}

await loadLanguage(language);
setLanguage(language);
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><Page /></MemoryRouter></QueryClientProvider>,
);
