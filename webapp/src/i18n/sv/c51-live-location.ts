/** Swedish dictionary, area c51-live-location: contract v0.18.144 (contract.json#liveLocation): Dispatch › Safety switch "Live location" (default off) and the adjust-pickup banner distance. Add new keys at the end of this file. Merged in ../sv.ts in this order. */
import type { enC51LiveLocation } from "../en/c51-live-location.ts";

export const svC51LiveLocation: Record<keyof typeof enC51LiveLocation, string> = {
  "Live location": "Liveposition",
  "From accept until pickup each side's phone sends its place to the other, also with the phone locked. The driver's Share my location is on by itself; the rider is asked once and after a yes it is on by itself on every ride. Each can switch it off for a ride. These positions are passed on live and never saved. The zone switch is off by default until the load test passes.": "Från att resan accepteras till upphämtningen skickar vardera sidans telefon sin plats till den andra, även när telefonen är låst. Förarens Dela min plats är på av sig själv; resenären får frågan en gång och efter ett ja är den på av sig själv på varje resa. Var och en kan stänga av den för en resa. Dessa positioner skickas vidare direkt och sparas aldrig. Zonens reglage är av som standard tills belastningstestet är godkänt.",
  "Riders and drivers can share their live location": "Resenärer och förare kan dela sin liveposition",
  "Off: the apps hide Share my location in this zone. Usual value: off until the load test passes.": "Av: apparna döljer Dela min plats i zonen. Vanligt värde: av tills belastningstestet är godkänt.",
  "Adjust-pickup banner from": "Banner för att justera upphämtning från",
  "0 = off, or 10 to 500 m. The rider app offers to move the pickup to the rider's GPS when the rider is farther than this from the pickup.": "0 = av, eller 10 till 500 m. Resenärsappen erbjuder att flytta upphämtningen till resenärens GPS när resenären är längre bort än så från upphämtningen.",
  "Live location could not be read from the server for this zone. Reload the page and try again.": "Liveposition kunde inte läsas från servern för den här zonen. Ladda om sidan och försök igen.",
};
