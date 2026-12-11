/** Swedish dictionary, area c87-old-position-offers: Dispatch › Exclusive › "Time to accept with an old position" (DispatchDocument.exclusive.oldPositionSeconds; contract v0.18.219 contract.json#oldPositionOffers, owner chose both A and B). Add new keys at the end of this file. Merged in ../sv.ts. */
import type { enC87OldPositionOffers } from "../en/c87-old-position-offers.ts";

export const svC87OldPositionOffers: Record<keyof typeof enC87OldPositionOffers, string> = {
  "Time to accept with an old position": "Tid att acceptera med gammal position",
  "A parked driver whose phone only re-sends its last position may be asleep: the offer runs out sooner and goes to the next driver. Never longer than the time to accept.": "En parkerad förare vars telefon bara skickar sin senaste position igen kan sova: erbjudandet går ut tidigare och går vidare till nästa förare. Aldrig längre än tiden att acceptera.",
  "Exclusive time with an old position": "Exklusiv tid med gammal position",
  "Exclusive time to accept with an old position": "Exklusiv tid att acceptera med gammal position",
  "Exclusive: time to accept with an old position must be 5 to 30 whole seconds.": "Exklusiv: tiden att acceptera med gammal position måste vara 5 till 30 hela sekunder.",
};
